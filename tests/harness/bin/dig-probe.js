#!/usr/bin/env node
// Survival digging, and the digging packet's other actions, through the packaged plugin. The
// console places one block at a time beside a client of each version, the client digs it as its
// own game would (start, a swing each tick, finish after the time the block takes by hand), and
// the server's console says whether the block is gone. The packets are written here instead of by
// mineflayer's dig(), which takes the block out of its own world as it sends the finish.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { cli, run, writeJson } from '../lib/cli.js'
import { startCalcite } from '../lib/backend.js'
import { prepareRegistry } from '../lib/bot.js'
import { consoleLiftFor, translationFaults } from '../lib/e2e.js'
import { ModernClient } from '../lib/modern-wire.js'
import { World } from '../lib/modern-world.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { clientLibrary, gameVersionOf, loadVersion, toProtocol } from '../lib/versions.js'

const require = createRequire(import.meta.url)
const mineflayer = require('mineflayer')

const NAME = 'DigProbe'
const DEFAULT_BLOCKS = 'birch_log,birch_planks,birch_leaves,oak_log,oak_planks,oak_leaves,dirt,sand,cobblestone'

const USAGE = `usage: node bin/dig-probe.js (--task <name> | --slot <n>) [options]

Digs blocks in survival, one client version after another, each on a fresh Calcite server with
Refract installed. Passes when the server's own console confirms every result.

  --clients <a,b,...>  client versions, default 47
  --blocks <a,b,...>   server block names to place and dig, default ${DEFAULT_BLOCKS}
  --actions            also cancel a dig, finish one too early, drop an item and a stack, let go of a
                       drawn bow and (from 1.9) swap hands
  --refused            also dig a block outside the world border, which the server refuses
  --fire               also put out fire and soul fire by hand, in survival and in creative mode, in
                       front of a second client of the same version; both must hear it
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>      default tests/harness/.cache/dig-probe/<time>, one folder per client
  --out <file>         where the summary goes (default standard output)`

const TICK = 50
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function until (what, ready, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await sleep(20)
  }
}

/** The number each version's client sends for an action: its place in the game's own enum. */
function actionsOf (protocol) {
  if (protocol >= 778) return { start: 0, cancel: 2, finish: 3, dropStack: 4, dropItem: 5, release: 6, swap: 8 }
  if (protocol === 777) return { start: 0, cancel: 2, finish: 3, dropStack: 4, dropItem: 5, release: 6, swap: 7 }
  return { start: 0, cancel: 1, finish: 2, dropStack: 3, dropItem: 4, release: 5, swap: protocol >= 107 ? 6 : null }
}

/** Milliseconds to dig `name` with an empty hand, by the server's rules. */
function handDigMs (name) {
  const block = require('minecraft-data')('1.20.4').blocksByName[name]
  if (!block) throw new Error(`no hardness known for ${name}`)
  const perTick = 1 / block.hardness / (block.harvestTools ? 100 : 30)
  return Math.ceil(1 / perTick) * TICK
}

/** A mineflayer client: 1.8 to 26.1. */
async function legacyDriver ({ protocol, port, trace, name }) {
  const lib = clientLibrary(protocol)
  const options = { host: '127.0.0.1', port, username: name, version: lib.version, auth: 'offline', hideErrors: true, checkTimeoutInterval: 60000 }
  const bot = mineflayer.createBot(options)
  prepareRegistry(bot.registry, protocol)
  if (lib.derived) options.protocolVersion = lib.announce
  const client = bot._client
  const driver = { ended: null, updates: [], acks: [], events: [] }
  client.on('packet', (data, meta) => {
    if (meta.state !== 'play') return
    trace('S>C', meta.name, data)
    if (meta.name === 'block_change') driver.updates.push(data.location)
    if (meta.name === 'acknowledge_player_digging') driver.acks.push(data)
    if (meta.name === 'world_event') driver.events.push(data)
  })
  const write = client.write
  client.write = function (name, params) {
    if (client.state === 'play') trace('C>S', name, params)
    return write.call(this, name, params)
  }
  bot.on('kicked', (reason) => { driver.ended = `kicked: ${JSON.stringify(reason)}` })
  bot.on('end', (reason) => { driver.ended ??= `ended: ${reason}` })
  bot.on('error', (e) => trace('---', 'error', e.message))
  let spawned = false
  bot.once('spawn', () => { spawned = true })
  await until('spawn', () => spawned || driver.ended, 20000)
  if (driver.ended) throw new Error(driver.ended)
  await bot.waitForChunksToLoad()
  let sequence = 0
  return Object.assign(driver, {
    lift: consoleLiftFor('calcite', protocol),
    mode: () => bot.game.gameMode,
    feet: () => bot.entity.position.floored(),
    shown: (p) => bot.blockAt(new (require('vec3').Vec3)(p.x, p.y, p.z))?.name ?? null,
    action: (status, location, face) => client.write('block_dig', { status, location, face, sequence: ++sequence }),
    swing: () => bot.swingArm(),
    holdFirst: () => bot.setQuickBarSlot(0),
    use: () => bot.activateItem(),
    quit: () => bot.quit()
  })
}

/** A client on the harness's own wire codec: 26.2 to 26.4.1. */
async function modernDriver ({ protocol, port, trace, name: username }) {
  const data = loadVersion(protocol, { prefer: 'supplement' })
  const report = { client: {}, server: { host: '127.0.0.1', port }, username, parseErrors: [], handlerErrors: [], kicked: null }
  const world = new World(data)
  const driver = { ended: null, updates: [], acks: [], events: [] }
  let position = null
  let mode = null
  let sequence = 0
  const client = new ModernClient(data, report, null, (name, p) => {
    if (client.state === 'play') trace('S>C', name, p)
    world.observe(name, p)
    if (name === 'login') mode = p.worldState.gamemode
    if (name === 'game_state_change' && p.reason === 'change_game_mode') mode = ['survival', 'creative', 'adventure', 'spectator'][p.gameMode]
    if (name === 'block_change') driver.updates.push(p.location)
    if (name === 'acknowledge_player_digging') driver.acks.push(p)
    if (name === 'world_event') driver.events.push(p)
    if (name === 'position') {
      const next = {}
      for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) next[k] = p[k] + (p.flags[k] ? position?.[k] ?? 0 : 0)
      position = next
      client.send('teleport_confirm', { teleportId: p.teleportId, ...next })
      client.send('position_look', { ...next, flags: { onGround: true, hasHorizontalCollision: false } })
      client.send('tick_end')
    }
  })
  const send = (name, fields) => { trace('C>S', name, fields); client.send(name, fields) }
  client.connect()
  const floored = () => ({ x: Math.floor(position.x), y: Math.floor(position.y), z: Math.floor(position.z) })
  await until('spawn', () => {
    if (client.failure) throw client.failure
    if (!position || !world.batches) return false
    const p = floored()
    return ![null, undefined, 'air'].includes(world.block({ ...p, y: p.y - 1 }))
  }, 20000)
  send('player_loaded')
  const ticks = setInterval(() => { try { client.send('tick_end') } catch {} }, TICK)
  return Object.assign(driver, {
    lift: 0,
    mode: () => { if (client.failure) driver.ended = client.failure.message; return mode },
    feet: floored,
    shown: (p) => world.block(p) ?? null,
    action: (status, location, face) => send('block_dig', { status, location, face, sequence: ++sequence }),
    // 26.3 replaced the swing sent with every dig by one the server makes itself.
    swing: () => { if (protocol === 776) client.send('arm_animation', { hand: 0 }) },
    holdFirst: () => send('held_item_slot', { slotId: 0 }),
    use: () => send('use_item', { hand: 0, sequence: ++sequence, rotation: { x: 0, y: 0 } }),
    quit: () => { clearInterval(ticks); client.leaving = true; client.socket.end() }
  })
}

async function probe ({ client: version, task, plugin, calcite, blocks, actions, refused, fire, logDir, log }) {
  const protocol = toProtocol(version)
  const port = portsFor(task).backend
  fs.mkdirSync(logDir, { recursive: true })
  const report = { client: gameVersionOf(protocol), protocol, ok: false, error: null, checks: [], faults: [] }
  const logFile = path.join(logDir, 'backend.log')
  const lines = []
  const t0 = Date.now()
  const brief = /chunk|registry|tags|commands|recipes|advancements|update_light|player_info/
  const trace = (way, name, data) => {
    const text = brief.test(name) ? '' : JSON.stringify(data, (_k, v) => typeof v === 'bigint' ? String(v) : v) ?? ''
    lines.push(`${String(Date.now() - t0).padStart(6)} ${way} ${name} ${text.slice(0, 300)}`)
  }
  const wanted = / (C>S (block_dig|use_item|block_place)|S>C (block_change|multi_block_change|world_event|acknowledge_player_digging|block_break_animation)) /
  const backend = await startCalcite({ port, calcite, plugin, gamemode: 'survival', copyLogTo: logFile })
  let me = null
  let other = null
  try {
    if (!backend.proc.lines.some(l => /Loaded plugin refract /.test(l))) throw new Error('Refract failed to load')
    me = await (protocol >= 776 ? modernDriver : legacyDriver)({ protocol, port, trace, name: NAME })
    await sleep(1000)
    if (me.mode() !== 'survival') throw new Error(`the client is in ${me.mode()}, not survival`)
    const does = actionsOf(protocol)
    const feet = me.feet()
    // Beside the client, at the height of its feet: in reach, in view and on the ground.
    let seen = { x: feet.x + 2, y: feet.y, z: feet.z }
    let at = `${seen.x} ${seen.y - me.lift} ${seen.z}`
    report.target = { client: seen, server: at }
    const command = backend.command

    /** Runs `line` on the console and returns the first new log line matching `re`. */
    const ask = async (line, re) => {
      const from = backend.proc.lines.length
      command(line)
      let hit
      await until(`an answer to "${line}"`, () => { hit = backend.proc.lines.slice(from).find(l => re.test(l)); return hit })
      return hit
    }
    const holds = async (condition) => (await ask(`execute if ${condition}`, /Test (passed|failed)/)).includes('Test passed')
    const serverHas = (block) => holds(`block ${at} minecraft:${block}`)
    const place = async (name) => {
      command(`setblock ${at} minecraft:${name}`)
      await until(`${name} at the client`, () => ![null, 'air'].includes(me.shown(seen)))
      await sleep(250)
    }
    const clear = async () => {
      command(`setblock ${at} minecraft:air`)
      command('kill @e[type=!minecraft:player]')
      command(`clear ${NAME}`)
      await sleep(300)
    }
    /** Digs for `ms`, swinging each tick, then sends `end`. */
    const dig = async (ms, end) => {
      me.action(does.start, seen, 1)
      const stop = Date.now() + ms
      while (Date.now() < stop) { me.swing(); await sleep(TICK) }
      me.action(end, seen, 1)
    }
    const check = async (name, fn) => {
      const c = { name, ok: false, error: null }
      report.checks.push(c)
      const from = lines.length
      try {
        me.mode()
        if (me.ended) throw new Error(me.ended)
        await fn(c)
        c.ok = true
      } catch (e) { c.error = e.message }
      c.packets = lines.slice(from).filter(l => wanted.test(l)).map(l => l.trim())
      log(`${name}: ${c.ok ? 'pass' : `FAIL (${c.error})`}`)
      await clear()
    }
    const expect = (ok, message) => { if (!ok) throw new Error(message) }

    for (const name of blocks) {
      await check(`dig ${name}`, async (c) => {
        await place(name)
        c.shown = me.shown(seen)
        c.ms = handDigMs(name)
        // Two ticks more than the server needs, for the timer's drift.
        await dig(c.ms + 2 * TICK, does.finish)
        await sleep(700)
        expect(await serverHas('air'), 'the server still has the block')
        expect(me.shown(seen) === 'air', `the client still sees ${me.shown(seen)}`)
      })
    }

    if (actions) {
      const ms = handDigMs('oak_planks')
      await check('cancel', async () => {
        await place('oak_planks')
        await dig(600, does.cancel)
        // Longer than the whole dig: a cancel taken for anything else would show.
        await sleep(ms + 1000)
        expect(await serverHas('oak_planks'), 'the block broke after a cancelled dig')
      })
      await check('finish too early', async () => {
        await place('oak_planks')
        await dig(300, does.finish)
        await sleep(500)
        expect(await serverHas('oak_planks'), 'the block broke at once')
        // The server keeps digging a block let go too early and breaks it when it is through.
        await sleep(ms)
        expect(await serverHas('air'), 'the server dropped the dig')
        expect(me.shown(seen) === 'air', `the client still sees ${me.shown(seen)}`)
      })
      const give = async (slot, item) => { command(`item replace entity ${NAME} ${slot} with minecraft:${item}`); await sleep(400) }
      const count = async (item) => {
        const m = /Found (\d+) matching/.exec(await ask(`clear ${NAME} minecraft:${item} 0`, /Found \d+ matching|No items were found/))
        return m ? Number(m[1]) : 0
      }
      const nowhere = { x: 0, y: 0, z: 0 }
      await check('drop one, then the stack', async (c) => {
        await give('hotbar.0', 'cobblestone 16')
        me.holdFirst()
        await sleep(200)
        c.counts = [await count('cobblestone')]
        for (const status of [does.dropItem, does.dropStack]) {
          me.action(status, nowhere, 0)
          await sleep(400)
          c.counts.push(await count('cobblestone'))
        }
        expect(c.counts.join() === '16,15,0', `the held stack went ${c.counts.join(', ')}`)
      })
      await check('let go of a drawn bow', async () => {
        await give('hotbar.0', 'bow')
        await give('inventory.0', 'arrow 5')
        me.holdFirst()
        await sleep(200)
        me.use()
        await sleep(1300)
        expect(!await holds('entity @e[type=minecraft:arrow]'), 'the bow shot before it was let go')
        me.action(does.release, nowhere, 0)
        await sleep(400)
        expect(await holds('entity @e[type=minecraft:arrow]'), 'no arrow was shot')
        expect(await count('bow') === 1, 'the bow left the inventory')
        expect(await count('arrow') === 4, `${await count('arrow')} arrows left of 5`)
      })
      if (does.swap !== null) {
        await check('swap hands', async () => {
          await give('hotbar.0', 'cobblestone 16')
          me.holdFirst()
          await sleep(200)
          const off = `items entity ${NAME} weapon.offhand minecraft:cobblestone`
          me.action(does.swap, nowhere, 0)
          await sleep(400)
          expect(await holds(off), 'the held stack is not in the offhand')
          me.action(does.swap, nowhere, 0)
          await sleep(400)
          expect(!await holds(off), 'the stack did not come back')
        })
      }
    }

    if (fire) {
      other = await (protocol >= 776 ? modernDriver : legacyDriver)({ protocol, port, trace: () => {}, name: `${NAME}2` })
      // Fire has been a block the client aims at since 1.16. An older client starts to dig the
      // block the fire is on, and its own server put out the fire on that side.
      const direct = protocol >= 735
      const above = { ...seen, y: seen.y + 1 }
      const fireAt = `${seen.x} ${seen.y - me.lift + 1} ${seen.z}`
      const hiss = protocol === 47 ? 1004 : 1009
      const heard = (who) => who.events.filter(e => e.effectId === hiss && e.location.x === above.x && e.location.y === above.y && e.location.z === above.z).length
      const light = async (base, name) => {
        await place(base)
        command(`setblock ${fireAt} minecraft:${name}`)
        await until(`${name} at the client`, () => ![null, 'air'].includes(me.shown(above)))
        await sleep(300)
      }
      const putOut = async (c, base, mode) => {
        const shown = me.shown(seen)
        c.shown = `${me.shown(above)} on ${shown}`
        me.events.length = other.events.length = 0
        me.action(does.start, direct ? above : seen, 1)
        me.swing()
        if (!direct && mode === 'survival') {
          // The client is now digging the block under the fire. It lets go before that breaks.
          await sleep(250)
          me.action(does.cancel, seen, 1)
        }
        await sleep(800)
        c.heard = { digger: heard(me), other: heard(other) }
        expect(await holds(`block ${fireAt} minecraft:air`), 'the fire still burns')
        expect(await serverHas(base), `the ${base} is gone`)
        expect(me.shown(above) === 'air' && me.shown(seen) === shown, `the client sees ${me.shown(above)} on ${me.shown(seen)}`)
        // From 26.4 the client that breaks the fire makes the sound itself, and the others get it
        // as the block breaking.
        if (protocol < 778) expect(c.heard.digger === 1 && c.heard.other === 1, `heard ${c.heard.digger} times, by the other client ${c.heard.other}`)
      }
      for (const mode of ['survival', 'creative']) {
        command(`gamemode ${mode} ${NAME}`)
        await until(mode, () => me.mode() === mode)
        for (const [base, name] of [['netherrack', 'fire'], ['soul_soil', 'soul_fire']]) {
          await check(`put out ${name} in ${mode} mode`, async (c) => {
            await light(base, name)
            await putOut(c, base, mode)
          })
          command(`setblock ${fireAt} minecraft:air`)
        }
      }
      command(`gamemode survival ${NAME}`)
      await until('survival', () => me.mode() === 'survival')
      if (!direct) {
        await check('dig on under the fire', async (c) => {
          await light('soul_soil', 'soul_fire')
          await dig(handDigMs('soul_soil') + 2 * TICK, does.finish)
          await sleep(700)
          expect(await holds(`block ${fireAt} minecraft:air`), 'the fire still burns')
          expect(await serverHas('air'), 'the block still stands')
          expect(me.shown(above) === 'air' && me.shown(seen) === 'air', `the client sees ${me.shown(above)} on ${me.shown(seen)}`)
        })
      }
      await check('put out fire that came with the chunk', async (c) => {
        await light('netherrack', 'fire')
        const home = `${feet.x + 0.5} ${feet.y - me.lift} ${feet.z + 0.5}`
        for (const who of [NAME, `${NAME}2`]) command(`tp ${who} ${feet.x + 2000} ${feet.y - me.lift} ${feet.z}`)
        await until('the chunk to go', () => me.shown(above) === null, 15000)
        for (const who of [NAME, `${NAME}2`]) command(`tp ${who} ${home}`)
        await until('the chunk to come back', () => ![null, 'air'].includes(me.shown(above)), 15000)
        await sleep(1000)
        await putOut(c, 'netherrack', 'survival')
      })
      command(`setblock ${fireAt} minecraft:air`)
      other.quit()
    }

    if (refused) {
      // A place not dug before: the server takes a finish at the place it last let someone start.
      seen = { ...seen, z: seen.z + 1 }
      at = `${seen.x} ${seen.y - me.lift} ${seen.z}`
      await check('refused outside the world border', async (c) => {
        await place('oak_planks')
        const original = me.shown(seen)
        // The border's edge runs between the client and the block.
        command(`worldborder center ${feet.x - 9} ${feet.z}`)
        command('worldborder set 20')
        await sleep(400)
        const told = () => me.updates.filter(p => p.x === seen.x && p.y === seen.y && p.z === seen.z).length
        const before = told()
        const acked = me.acks.length
        await dig(handDigMs('oak_planks') + 2 * TICK, does.finish)
        c.toldDuringDig = told() - before
        const atFinish = told()
        await sleep(700)
        c.toldAfterFinish = told() - atFinish
        c.acks = me.acks.length - acked
        expect(await serverHas('oak_planks'), 'the block broke')
        expect(me.shown(seen) === original, `the client sees ${me.shown(seen)}`)
        // A client takes the block out of its world as it sends the finish. Nothing puts it back
        // unless the server says what is there, or (from 1.19) acknowledges the action.
        expect(c.toldAfterFinish > 0 || c.acks > 0, 'nothing after the finish tells the client the block is still there')
      })
      command('worldborder set 59999968')
    }
    me.mode()
    if (me.ended) throw new Error(me.ended)
  } catch (e) {
    report.error = e.message
  } finally {
    try { me?.quit() } catch {}
    try { other?.quit() } catch {}
    await sleep(300)
    await backend.stop()
    fs.writeFileSync(path.join(logDir, 'trace.txt'), lines.join('\n') + '\n')
  }
  report.faults = translationFaults(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '')
  report.ok = !report.error && report.faults.length === 0 && report.checks.length > 0 && report.checks.every(c => c.ok)
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: '47' },
    blocks: { type: 'string', default: DEFAULT_BLOCKS },
    actions: { type: 'boolean' },
    refused: { type: 'boolean' },
    fire: { type: 'boolean' },
    plugin: { type: 'string' },
    calcite: { type: 'string' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  const log = (m) => process.stderr.write(`[dig-probe] ${m}\n`)
  const plugin = values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite')
  if (!fs.existsSync(plugin)) throw new Error('Run bash plugin/build.sh first or supply --plugin')
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'dig-probe', String(Date.now()))
  const list = (s) => s.split(',').map(x => x.trim()).filter(Boolean)
  const summary = { ok: true, plugin, logDir, clients: [] }
  for (const client of list(values.clients)) {
    const protocol = toProtocol(client)
    log(`${gameVersionOf(protocol)} (${protocol})`)
    const report = await probe({
      client, plugin, task: taskFrom(values), calcite: values.calcite, blocks: list(values.blocks),
      actions: values.actions, refused: values.refused, fire: values.fire,
      logDir: path.join(logDir, String(protocol)), log: (m) => log(`  ${m}`)
    })
    summary.clients.push(report)
    if (!report.ok) summary.ok = false
    log(`${report.client}: ${report.ok ? 'PASS' : 'FAIL'}${report.error ? ` (${report.error})` : ''}${report.faults.length ? ` ${report.faults[0]}` : ''}`)
  }
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
