#!/usr/bin/env node
// Players of many versions dig blocks they only have stand-ins for, all at once, each at the speed its
// own game would dig at with what it has been told (engine/dig_speed.calx). The server's console says
// whether every block is gone when the player's game says so. Counts what the help costs.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { startCalcite } from '../lib/backend.js'
import { prepareRegistry } from '../lib/bot.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { consoleLiftFor, translationFaults } from '../lib/e2e.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { slowRelay } from '../lib/survival/latency.js'
import { PACKS_OFF } from '../lib/survival/packs.js'
import { clientLibrary, toProtocol } from '../lib/versions.js'

const require = createRequire(import.meta.url)
const mineflayer = require('mineflayer')
const { Vec3 } = require('vec3')
const usage = `usage: node bin/dig-speed.js (--task <name> | --slot <n>) [--clients <a,b,...>] [--players <n>] [--rounds 3]
  [--latency <ms round trip>] [--plugin <file>] [--calcite <exe>] [--log-dir <dir>]`

// What is dug, with what, and how many ticks the server needs. The creaking heart is a log to clients
// before 1.21.4 and the chest an oak one before 1.21.9. Without wax it would turn green now and then.
const DIGS = [
  { block: 'waxed_copper_chest', item: 'iron_pickaxe', server: 15 },
  { block: 'creaking_heart', item: 'diamond_axe', server: 38 },
  { block: 'stone', item: 'iron_pickaxe', server: 8 }
]
const TOOLS = { pickaxe: 1, axe: 2, shovel: 3, hoe: 4 }
const SPEEDS = { iron: 6, diamond: 8 }
const FATIGUE = [1, 0.3, 0.09, 0.0027, 0.00081]

/** Each version's profile of every block state, from `gen.digging`. */
function readProfiles (file) {
  const b = fs.readFileSync(file)
  let at = 0
  const varint = () => { let n = 0; for (let s = 0; ; s += 7) { const v = b[at++]; n |= (v & 127) << s; if (v < 128) return n } }
  const profiles = Array.from({ length: b[at++] + 1 }, () => { at += 5; return { hardness: b.readFloatBE(at - 5), tools: b[at - 1] } })
  return Array.from({ length: b[at++] }, () => {
    const protocol = b.readUInt16BE(at)
    at += 2
    const states = []
    for (let runs = varint(); runs > 0; runs--) {
      const p = profiles[b[at++]]
      for (let n = varint(); n > 0; n--) states.push(p)
    }
    return { protocol, states }
  })
}

run(async () => {
  const { values } = cli(usage, {
    task: { type: 'string' }, slot: { type: 'string' }, plugin: { type: 'string' }, calcite: { type: 'string' },
    clients: { type: 'string', default: '47,110,340,393,498,754,763,765,766,770,775' }, players: { type: 'string' },
    rounds: { type: 'string', default: '3' }, latency: { type: 'string', default: '0' }, 'log-dir': { type: 'string' }
  })
  const protocols = values.clients.split(',').map(s => toProtocol(s.trim()))
  const count = Number(values.players ?? protocols.length)
  const versions = readProfiles(path.join(repoRoot(), 'engine/gen/digging.bin'))
  const ports = portsFor(taskFrom(values))
  const dir = values['log-dir'] || path.join(cacheRoot(), 'dig-speed', String(Date.now()))
  fs.mkdirSync(dir, { recursive: true })
  const log = path.join(dir, 'backend.log')
  const host = await startCalcite({
    port: ports.backend, plugin: values.plugin || path.join(repoRoot(), 'build/plugin/refract.calcite'), calcite: values.calcite, copyLogTo: log, pluginConfig: PACKS_OFF, properties: { 'max-players': count + 1 }
  })
  const latency = Number(values.latency)
  const relay = latency ? await slowRelay({ port: ports.spare[0], target: ports.backend, rtt: latency }) : null
  const ask = async (condition) => {
    const from = host.proc.lines.length
    host.command(`execute if ${condition}`)
    for (let i = 0; i < 250; i++) {
      const hit = host.proc.lines.slice(from).find(l => /Test (passed|failed)/.test(l))
      if (hit) return hit.includes('passed')
      await sleep(20)
    }
    throw new Error('no answer from the console')
  }
  const players = []
  const rows = []
  try {
    if (!host.proc.lines.some(l => /Loaded plugin refract /.test(l))) throw new Error('Refract failed to load')
    for (let i = 0; i < count; i++) {
      players.push(await join(protocols[i % protocols.length], `Digger${i}`, relay ? ports.spare[0] : ports.backend, versions))
    }
    for (const [i, p] of players.entries()) {
      // Out of each other's sight: in a crowd each bot has every other one's swings to read, and falls behind.
      const [x, z] = [(i % 8) * 160, Math.floor(i / 8) * 160]
      p.at = [x, -60, z - 2]
      host.command(`tp ${p.name} ${x}.5 -60 ${z}.5`)
    }
    await sleep(3000 + latency)
    for (let round = 0; round < Number(values.rounds); round++) {
      for (const dig of DIGS) {
        for (const p of players) {
          host.command(`item replace entity ${p.name} hotbar.0 with minecraft:${dig.item}`)
          host.command(`setblock ${p.at.join(' ')} minecraft:${dig.block}`)
        }
        for (let i = 0; i < 300 && !players.every(p => p.sees()?.hardness); i++) await sleep(50)
        const blind = players.filter(p => !p.sees()?.hardness)
        if (blind.length) throw new Error(`not shown the block: ${blind.map(p => `${p.name} (${p.protocol}) at ${p.bot.entity.position}, wants ${p.at}, has ${p.bot.blockAt(new Vec3(p.at[0], p.at[1], p.at[2]))?.name}, ${p.ended ?? 'connected'}`).join('; ')}`)
        await sleep(400 + latency)
        const lag = monitorEventLoopDelay({ resolution: 10 })
        lag.enable()
        const dug = await Promise.all(players.map(p => p.dig(dig)))
        lag.disable()
        await sleep(300 + latency)
        for (const [i, p] of players.entries()) {
          const gone = await ask(`block ${p.at.join(' ')} minecraft:air`)
          rows.push({ protocol: p.protocol, block: dig.block, server: dig.server, gone, plain: p.plain(), ...dug[i] })
        }
        for (const p of players) host.command(`setblock ${p.at.join(' ')} minecraft:air`)
        const waits = dug.flatMap(d => d.wait ?? []).sort((a, b) => a - b)
        console.error(`round ${round + 1}, ${dig.block}: ${rows.slice(-count).filter(r => r.gone && r.plain).length} of ${count} as they should be, help after ${waits.length ? `${waits[0]} to ${waits.at(-1)} ms, half of it within ${waits[waits.length >> 1]}` : 'no'} ms, this program at most ${Math.round(lag.max / 1e6)} ms late`)
      }
    }
  } finally {
    for (const p of players) p.bot.quit()
    await sleep(500)
    await host.stop()
    await relay?.close?.()
  }
  const faults = translationFaults(fs.readFileSync(log, 'utf8'))
  const lines = []
  for (const protocol of new Set(protocols)) {
    for (const { block, server } of DIGS) {
      const all = rows.filter(r => r.protocol === protocol && r.block === block)
      if (!all.length) continue
      const of = f => `${Math.min(...all.map(f))}-${Math.max(...all.map(f))}`
      lines.push(`${protocol}\t${block}\t${server}\t${of(r => r.alone)}\t${of(r => r.ticks)}\t${all.filter(r => r.gone).length}/${all.length}\t${of(r => r.packets)}\t${all.every(r => r.plain) ? 'yes' : 'NO'}`)
    }
  }
  console.log(['client', 'block', 'server ticks', 'alone', 'with help', 'gone', 'packets', 'all taken back'].join('\t'))
  console.log(lines.join('\n'))
  for (const f of faults.slice(0, 10)) console.log(f)
  const ok = rows.length > 0 && !faults.length && rows.every(r => r.gone && r.plain)
  writeJson(path.join(dir, 'report.json'), { ok, count, latency, faults, rows })
  console.log(ok ? 'PASS' : 'FAIL', dir)
  return ok ? 0 : 1
})

/** A player that digs as its own game does. */
async function join (protocol, name, port, versions) {
  const lib = clientLibrary(protocol)
  const options = { host: '127.0.0.1', port, username: name, version: lib.version, auth: 'offline', hideErrors: true, checkTimeoutInterval: 60000 }
  const bot = mineflayer.createBot(options)
  prepareRegistry(bot.registry, protocol)
  if (lib.derived) options.protocolVersion = lib.announce
  const { states } = versions.find(v => v.protocol >= protocol)
  // The numbers of haste and mining fatigue went down by one in 1.20.2.
  const first = protocol < 764 ? 1 : 0
  const p = { bot, protocol, name, at: null, haste: 0, fatigue: 0, factor: 1, packets: 0, ended: null, plain: () => !p.haste && !p.fatigue && p.factor === 1 }
  bot.on('end', reason => { p.ended ??= String(reason) })
  bot.on('kicked', reason => { p.ended = JSON.stringify(reason) })
  bot.on('error', () => {})
  const lift = consoleLiftFor('calcite', protocol)
  bot._client.on('packet', (data, { name }) => {
    if (!/^(entity_effect|remove_entity_effect|entity_update_attributes)$/.test(name) || data.entityId !== bot.entity?.id) return
    p.packets++
    p.helped ??= Date.now()
    const effect = { 3: 'haste', 4: 'fatigue' }[data.effectId + 1 - first]
    // Older games keep the higher level.
    if (name === 'entity_effect' && effect) p[effect] = Math.max(p[effect], data.amplifier + 1)
    if (name === 'remove_entity_effect' && effect) p[effect] = 0
    if (name === 'entity_update_attributes') {
      const speed = data.properties.find(a => /block_break_speed/.test(String(a.key)))
      if (speed) p.factor = speed.modifiers.reduce((n, m) => n * (1 + m.amount), 1)
    }
  })
  let spawned = false
  bot.once('spawn', () => { spawned = true })
  for (let i = 0; i < 400 && !spawned && !p.ended; i++) await sleep(50)
  if (!spawned) throw new Error(`${name} (${protocol}) didn't get into the world: ${p.ended ?? 'too late'}`)
  await bot.waitForChunksToLoad()
  p.sees = () => states[bot.blockAt(new Vec3(p.at[0], p.at[1] + lift, p.at[2]))?.stateId]
  let sequence = 0
  p.dig = async ({ item }) => {
    if (p.ended) throw new Error(`${protocol} is gone: ${p.ended}`)
    const [kind, tool] = item.split('_')
    const { hardness, tools } = p.sees() ?? {}
    if (!hardness) throw new Error(`${protocol} was not shown the block`)
    const right = (tools >> TOOLS[tool] & 1) === 1
    const own = (right ? SPEEDS[kind] : 1) / hardness / (right || !(tools & 1) ? 30 : 100)
    const act = status => bot._client.write('block_dig', { status, location: { x: p.at[0], y: p.at[1] + lift, z: p.at[2] }, face: 1, sequence: ++sequence })
    bot.setQuickBarSlot(0)
    p.packets = 0
    p.helped = null
    const began = Date.now()
    act(0)
    let [done, ticks] = [0, 0]
    while (done < 1 && ticks < 600) {
      bot.swingArm()
      ticks++
      done += own * p.factor * (1 + 0.2 * p.haste) * FATIGUE[Math.min(p.fatigue, 4)]
      await sleep(Math.max(0, began + ticks * 50 - Date.now()))
    }
    act(2)
    // Until the server's word on the end of the dig is here.
    for (let i = 0; i < 40 && !p.plain(); i++) await sleep(50)
    return { ticks, alone: Math.ceil(1 / own), packets: p.packets, wait: p.helped && p.helped - began }
  }
  return p
}
