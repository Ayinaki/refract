#!/usr/bin/env node
// An ordinary evening: many players of mixed versions on one server, doing what players do, while the server's memory
// and time are measured. The same evening with 26.4.1 players only says what of it is Refract's.
import { fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { startCalcite } from '../lib/backend.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { FLOOR, PORTAL, homeOf } from '../lib/evening/player.js'
import { machineLoad, watchProcess } from '../lib/evening/measure.js'
import { summarize, told } from '../lib/evening/summary.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { overBudget } from '../lib/survival/diagnostics.js'
import { PACKS_OFF } from '../lib/survival/packs.js'
import { ServerView } from '../lib/survival/server.js'
import { toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/evening.js --task <name> [options]

  --players <n>       how many play, default 10
  --first <n>         the first player's number, default 0. It decides where they live and which ways they fly
  --clients <a,b,..>  their versions, in turn. Default 1.8.9,1.12.2,1.16.5,1.20.1,1.21.1,1.21.8,26.4.1
  --minutes <n>       how long they play, default 8
  --stay <seconds>    how long a player stays before leaving for some seconds, default 240
  --only <a,b,..>     only some of build, chest, fight, stroll, fly, land, nether
  --view <chunks>     the server's view distance, default 8
  --per-process <n>   players in one process, default 6
  --rest <seconds>    how long the empty server is watched before and after, default 45
  --record            keep what the server sent the first 26.4.1 player, for tools/xlate
  --plugin <path>     default build/plugin/refract.calcite
  --calcite <exe>     default as in the survival suite
  --log-dir <dir>     default tests/harness/.cache/evening/<time>`

const HALF = 47

/** A village in the sky: a floor with a house's place and a chest for each player, and a way to the Nether. */
async function buildVillage (server, players) {
  for (const rule of ['keep_inventory true', 'mob_griefing false', 'advance_time true']) await server.order(`gamerule minecraft:${rule}`)
  await server.order(`forceload add ${-HALF - 1} ${-HALF - 1} ${HALF} ${HALF}`)
  const fill = (a, b, block) => server.order(`fill ${a.join(' ')} ${b.join(' ')} minecraft:${block}`)
  for (let ms = 0; ; ms += 500) {
    try { await fill([-HALF, FLOOR, -HALF], [HALF, FLOOR, HALF], 'stone_bricks'); break } catch (e) { if (ms > 60000) throw e; await sleep(500) }
  }
  // Light, so that only the zombies a player asks for come.
  for (let x = -40; x <= 40; x += 9) for (let z = -40; z <= 40; z += 9) await server.order(`setblock ${x} ${FLOOR} ${z} minecraft:sea_lantern`)
  for (let n = 0; n < players; n++) {
    const h = homeOf(n)
    const items = ['stone 40', 'oak_log 32', 'iron_ingot 12', 'copper_ingot 20', 'resin_brick 16', 'pale_oak_planks 30'].map((s, i) => { const [id, count] = s.split(' '); return `{Slot:${i === 5 ? 9 : i}b,id:"minecraft:${id}",count:${count}}` })
    await server.order(`setblock ${h.x} ${h.y} ${h.z - 2} minecraft:chest[facing=south]{Items:[${items}]}`)
  }
  const { x, y, z } = PORTAL
  await fill([x - 1, y - 1, z], [x + 2, y + 3, z], 'obsidian')
  await fill([x, y, z], [x + 1, y + 2, z], 'nether_portal[axis=x]')
  await server.order(`setworldspawn 0 ${FLOOR + 1} 0`)
}

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' }, slot: { type: 'string' }, players: { type: 'string', default: '10' }, first: { type: 'string', default: '0' }, clients: { type: 'string', default: '1.8.9,1.12.2,1.16.5,1.20.1,1.21.1,1.21.8,26.4.1' },
    minutes: { type: 'string', default: '8' }, stay: { type: 'string', default: '240' }, only: { type: 'string' }, view: { type: 'string', default: '8' }, 'per-process': { type: 'string', default: '6' },
    rest: { type: 'string', default: '45' }, record: { type: 'boolean', default: false }, plugin: { type: 'string' }, calcite: { type: 'string' }, 'log-dir': { type: 'string' }
  })
  const dir = values['log-dir'] || path.join(cacheRoot(), 'evening', String(Date.now()))
  fs.mkdirSync(dir, { recursive: true })
  const players = Number(values.players)
  if (!(players >= 1 && players <= 60)) throw new Error('Use 1 to 60 players')
  const first = Number(values.first)
  const protocols = values.clients.split(',').map(v => toProtocol(v.trim()))
  const log = m => console.log(`[evening] ${m}`)
  const lines = []
  const backend = await startCalcite({
    port: portsFor(taskFrom(values)).backend, calcite: values.calcite, plugin: values.plugin || path.join(repoRoot(), 'build/plugin/refract.calcite'), copyLogTo: path.join(dir, 'backend.log'),
    viewDistance: Number(values.view), pluginConfig: PACKS_OFF,
    properties: { 'level-type': 'minecraft:normal', 'generator-settings': '{}', difficulty: 'normal', 'max-players': players + 1, 'allow-flight': false }
  })
  const report = { players, protocols, minutes: Number(values.minutes), samples: [], profiles: [], marks: {}, people: [], stray: [], late: [] }
  const mark = name => { report.marks[name] = Date.now(); log(name) }
  const workers = []
  let stopWatching = () => {}
  try {
    const server = new ServerView(backend, 'Nobody')
    server.patience = 60000
    await buildVillage(server, first + players)
    const load = machineLoad()
    stopWatching = watchProcess(backend.proc.child.pid, 5, s => report.samples.push({ ...s, load: load(), free: Math.round(os.freemem() / 1048576) }))
    mark('empty')
    await sleep(Number(values.rest) * 1000)
    mark('coming')
    const each = Number(values['per-process'])
    const reports = []
    for (let n = 0; n < players; n++) {
      if (n % each === 0) {
        const child = fork(fileURLToPath(new URL('../lib/evening/worker.js', import.meta.url)), { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: ['--max-old-space-size=3072'] })
        child.stderr.on('data', d => lines.push(String(d)))
        child.on('exit', code => { if (code) report.stray.push(`a player process ended with ${code}`) })
        child.on('message', async m => {
          if (m.ask) { try { child.send({ answer: m.ask, lines: await server.ask(m.command) }) } catch (e) { if (child.connected) child.send({ answer: m.ask, error: e.message }) } }
          if (m.report) { reports.push(m.report) }
          if (m.stray) report.stray.push(m.stray)
          if (m.late !== undefined) report.late.push({ at: Date.now(), ms: m.late, mb: m.mb })
        })
        workers.push(child)
      }
      workers.at(-1).send({ player: { n: first + n, protocol: protocols[n % protocols.length], port: backend.port, stay: Number(values.stay), only: values.only?.split(','), record: values.record && n === protocols.indexOf(779) ? dir : null } })
      await sleep(1500)
    }
    mark('playing')
    const end = Date.now() + Number(values.minutes) * 60000
    while (Date.now() < end) {
      await sleep(Math.min(30000, Math.max(0, end - Date.now())))
      if (!backend.proc.alive()) throw new Error('the server ended')
      report.profiles.push({ at: Date.now(), text: await server.ask('profile plugins'), mspt: await server.ask('mspt') })
      const s = report.samples.at(-1)
      if (s) log(`${Math.round((Date.now() - report.marks.playing) / 1000)} s: ${s.private.toFixed(0)} MiB, machine ${(s.load * 100).toFixed(0)} %, ${s.free} MiB free`)
      if (os.freemem() < 2 * 1024 ** 3) { report.stopped = 'less than 2 GB of memory free on this machine'; break }
    }
    mark('leaving')
    for (const w of workers) w.send({ over: true })
    for (const by = Date.now() + 120000; reports.length < players && Date.now() < by;) await sleep(200)
    report.people = reports.sort((a, b) => Number(a.name.slice(3)) - Number(b.name.slice(3)))
    mark('left')
    await sleep(Number(values.rest) * 1000)
    report.profiles.push({ at: Date.now(), text: await server.ask('profile plugins'), mspt: await server.ask('mspt'), health: await server.ask('health') })
    mark('end')
  } finally {
    stopWatching()
    for (const w of workers) w.kill()
    await backend.stop()
  }
  const text = fs.readFileSync(path.join(dir, 'backend.log'), 'utf8').split('\n')
  report.faults = text.filter(l => /refract/i.test(l) && /WARN|ERROR|error|fault/.test(l)).slice(0, 200)
  report.overBudget = overBudget(text)
  if (lines.length) fs.writeFileSync(path.join(dir, 'players.log'), lines.join(''))
  report.summary = summarize(report)
  writeJson(path.join(dir, 'report.json'), report)
  for (const l of told(report.summary)) log(l)
  log(`in ${dir}`)
  return 0
})
