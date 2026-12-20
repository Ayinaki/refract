// A mineflayer bot that joins a server as a given Minecraft version and runs a fixed scenario,
// stage by stage, each with a timeout. See docs/dev/TESTING.md, "bot".

import fs from 'node:fs'
import { createRequire } from 'node:module'
import { gameVersionOf, toProtocol, loadVersion } from './versions.js'
import { packetTable } from './protocol.js'

const require = createRequire(import.meta.url)
const mineflayer = require('mineflayer')
const { Vec3 } = require('vec3')
// The protodef minecraft-protocol itself loads, so the patch below reaches its parsers.
const protodef = createRequire(require.resolve('minecraft-protocol'))('protodef')

export const STAGES = ['login', 'spawn', 'chunks', 'move', 'chat', 'blocks', 'inventory', 'stay', 'leave']

// Servers send a keep-alive every 15 s (vanilla and Calcite), so a stay this long or longer must
// see one answered.
const KEEP_ALIVE_MS = 16000

// Every parse problem in this process, whatever client it comes from: minecraft-protocol only logs
// trailing bytes and partial reads to the console, so its parser is wrapped to record them.
const parseProblems = []
let tracked = null // { version, state } of the bot being run

function nameOf (buffer) {
  if (!tracked) return null
  let id = 0; let shift = 0; let i = 0
  for (;;) {
    if (i >= buffer.length || shift > 28) return null
    const b = buffer[i++]
    id |= (b & 0x7f) << shift
    if (!(b & 0x80)) break
    shift += 7
  }
  try {
    return { id, name: packetTable(tracked.versionData, tracked.state, 'toClient').byId.get(id) ?? null }
  } catch {
    return { id, name: null }
  }
}

let patched = false
function patchParser () {
  if (patched) return
  patched = true
  const proto = protodef.FullPacketParser.prototype
  const original = proto.parsePacketBuffer
  proto.parsePacketBuffer = function (buffer) {
    let r
    try {
      r = original.call(this, buffer)
    } catch (e) {
      const n = nameOf(buffer)
      parseProblems.push({ kind: e.partialReadError ? 'partial read' : 'parse error', state: tracked?.state ?? null, id: n?.id ?? null, name: n?.name ?? null, size: buffer.length, error: e.message })
      throw e
    }
    if (r.metadata.size !== buffer.length) {
      const n = nameOf(buffer)
      parseProblems.push({ kind: 'trailing bytes', state: tracked?.state ?? null, id: n?.id ?? null, name: r.data?.name ?? n?.name ?? null, size: buffer.length, read: r.metadata.size, error: `${buffer.length - r.metadata.size} bytes left over` })
    }
    return r
  }
}

function withTimeout (promise, ms, what) {
  let t
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_resolve, reject) => { t = setTimeout(() => reject(new Error(`${what}: timed out after ${ms} ms`)), ms) })
  ])
}

function once (emitter, event, ms, what, filter = () => true) {
  return withTimeout(new Promise((resolve) => {
    const h = (...a) => { if (filter(...a)) { emitter.off(event, h); resolve(a) } }
    emitter.on(event, h)
  }), ms, what)
}

// Packets whose fields are too big or too many to be worth a line in a trace.
const TRACE_BRIEF = new Set(['map_chunk', 'registry_data', 'tags', 'declare_commands', 'declare_recipes', 'unlock_recipes', 'advancements', 'update_light', 'player_info', 'chunk_batch_start', 'chunk_batch_finished', 'recipe_book_add'])

function traceValue (data) {
  try {
    const text = JSON.stringify(data, (_k, v) => typeof v === 'bigint' ? v.toString() : (v && v.type === 'Buffer' ? `<${v.data.length} bytes>` : v))
    return text.length > 400 ? text.slice(0, 400) + '...' : text
  } catch (e) {
    return `<${e.message}>`
  }
}

/**
 * Writes one line per packet the client sends or receives to `file`: milliseconds since the
 * start, direction (`C>S` sent, `S>C` received), state, name and fields (shortened).
 */
function traceClient (client, file) {
  const t0 = Date.now()
  const fd = fs.openSync(file, 'w')
  const line = (dir, state, name, data) => {
    const fields = TRACE_BRIEF.has(name) ? '' : ' ' + traceValue(data)
    fs.writeSync(fd, `${String(Date.now() - t0).padStart(6)} ${dir} ${state} ${name}${fields}\n`)
  }
  client.on('packet', (data, meta) => line('S>C', meta.state, meta.name, data))
  const write = client.write
  client.write = function (name, params) {
    line('C>S', client.state, name, params)
    return write.call(this, name, params)
  }
  client.once('end', () => { try { fs.closeSync(fd) } catch {} })
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Runs the scenario. Options: `host`, `port`, `version` (protocol or game version), `username`,
 * `timeoutMs` per stage (default 20000), `stages` (default all), `stayMs` (how long the `stay`
 * stage idles, default 20000), `log` (a function), `trace` (a file for one line per packet).
 * Never throws: returns the report.
 */
export async function runBot ({ host = '127.0.0.1', port, version, username = 'RefractBot', timeoutMs = 20000, stages = STAGES, stayMs = 20000, log = () => {}, trace = null }) {
  patchParser()
  parseProblems.length = 0
  const protocol = toProtocol(version)
  const gameVersion = gameVersionOf(protocol)
  const report = {
    client: { protocol, gameVersion, library: `mineflayer ${require('mineflayer/package.json').version}` },
    server: { host, port },
    username,
    ok: false,
    stages: [],
    parseErrors: [],
    handlerErrors: [],
    kicked: null,
    ended: null
  }
  let versionData = null
  try { versionData = loadVersion(protocol) } catch {}
  tracked = { versionData, state: 'handshaking' }

  const bot = mineflayer.createBot({ host, port, username, version: gameVersion, auth: 'offline', hideErrors: true, checkTimeoutInterval: 60000, physicsEnabled: true })
  const client = bot._client
  client.on('state', (s) => { tracked.state = s })
  if (trace) traceClient(client, trace)
  // A listener that throws (mineflayer decoding a chunk, say) would otherwise take the process
  // down: record it against the packet's name and carry on.
  const emit = client.emit
  client.emit = function (event, ...args) {
    try {
      return emit.call(this, event, ...args)
    } catch (e) {
      report.handlerErrors.push({ event, error: e.message })
      log(`handler for ${event} threw: ${e.message}`)
      return true
    }
  }
  client.on('error', (e) => log(`client error: ${e.message}`))
  bot.on('error', (e) => log(`bot error: ${e.message}`))
  bot.on('kicked', (reason) => { report.kicked = typeof reason === 'string' ? reason : JSON.stringify(reason) })
  bot.on('end', (reason) => { report.ended = String(reason) })
  // Listened for from the start: the server's first health update can come before the login
  // stage has finished, and mineflayer emits 'spawn' only once.
  const spawned = new Promise(resolve => bot.once('spawn', resolve))

  let failed = false
  const stage = async (name, fn, ms = timeoutMs) => {
    if (!stages.includes(name)) return
    const s = { name, ok: false, ms: 0, error: null, detail: null }
    report.stages.push(s)
    if (failed) { s.error = 'skipped: an earlier stage failed'; return }
    const t0 = Date.now()
    const errsBefore = parseProblems.length + report.handlerErrors.length
    try {
      s.detail = await withTimeout(Promise.resolve().then(fn), ms, name) ?? null
      const errsNow = parseProblems.length + report.handlerErrors.length
      if (errsNow > errsBefore) throw new Error(`${errsNow - errsBefore} packet parse or handler errors during this stage`)
      if (report.kicked) throw new Error(`kicked: ${report.kicked}`)
      s.ok = true
    } catch (e) {
      s.error = e.message
      failed = true
    }
    s.ms = Date.now() - t0
    log(`${name}: ${s.ok ? 'pass' : 'FAIL'} (${s.ms} ms)${s.error ? ` ${s.error}` : ''}`)
  }

  const ended = new Promise(resolve => bot.once('end', resolve))
  const dead = () => report.kicked ? new Error(`kicked: ${report.kicked}`) : new Error(`connection ended: ${report.ended}`)
  const orDead = (p) => Promise.race([p, ended.then(() => { throw dead() })])

  await stage('login', () => orDead(once(bot, 'login', timeoutMs, 'login')).then(() => ({ entityId: bot.entity?.id, gameMode: bot.game?.gameMode })))
  await stage('spawn', async () => {
    await orDead(withTimeout(spawned, timeoutMs, 'spawn'))
    const p = bot.entity.position
    return { position: { x: p.x, y: p.y, z: p.z }, dimension: bot.game.dimension, gameMode: bot.game.gameMode }
  })
  await stage('chunks', async () => {
    await orDead(bot.waitForChunksToLoad())
    const columns = bot.world.getColumns().length
    const below = bot.blockAt(bot.entity.position.offset(0, -1, 0))
    if (columns === 0) throw new Error('no chunk columns loaded')
    if (!below) throw new Error('the block under the bot is not loaded')
    return { columns, blockBelow: below.name }
  })
  await stage('move', async () => {
    const start = bot.entity.position.clone()
    // The server's own teleports come as forced moves; a refused move is one that puts the bot
    // back near where it started.
    const forced = []
    const onForced = () => { const p = bot.entity.position; forced.push({ x: p.x, y: p.y, z: p.z, fromStart: Number(p.distanceTo(start).toFixed(2)) }) }
    bot.on('forcedMove', onForced)
    await bot.look(-Math.PI / 2, 0, true) // face +x
    bot.setControlState('forward', true)
    const deadline = Date.now() + timeoutMs - 3000
    while (bot.entity.position.distanceTo(start) < 3 && Date.now() < deadline) await sleep(50)
    bot.setControlState('forward', false)
    await sleep(1500) // a correction comes as a forced move within a few ticks
    bot.off('forcedMove', onForced)
    const end = bot.entity.position
    const moved = end.distanceTo(start)
    if (moved < 2) throw new Error(`ended ${moved.toFixed(2)} blocks from the start${forced.length ? ` after ${forced.length} server corrections` : ''}`)
    return { from: start, to: { x: end.x, y: end.y, z: end.z }, moved: Number(moved.toFixed(2)), forcedMoves: forced }
  })
  await stage('chat', async () => {
    const text = `refract-${Math.floor(Math.random() * 1e6)}`
    const heard = once(bot, 'messagestr', timeoutMs, 'chat echo', (msg) => String(msg).includes(text))
    bot.chat(text)
    const [msg] = await orDead(heard)
    return { sent: text, received: String(msg) }
  })
  let placedItem = null
  await stage('blocks', async () => {
    const feet = bot.entity.position.floored()
    const target = feet.offset(2, -1, 0)
    const block = bot.blockAt(target)
    if (!block || block.name === 'air') throw new Error(`no block to break at ${target}`)
    const broken = once(bot, `blockUpdate:${target}`, timeoutMs, 'break update', (_old, now) => now && now.type !== block.type)
    await bot.dig(block, true)
    await orDead(broken)
    // Put a block back with an item set in the hotbar, as the creative menu does.
    const Item = require('prismarine-item')(bot.registry)
    const itemName = bot.registry.itemsByName.dirt ? 'dirt' : 'stone'
    placedItem = itemName
    await bot.creative.setInventorySlot(36, new Item(bot.registry.itemsByName[itemName].id, 1))
    await bot.equip(bot.registry.itemsByName[itemName].id, 'hand')
    const below = bot.blockAt(target.offset(0, -1, 0))
    const placed = once(bot, `blockUpdate:${target}`, timeoutMs, 'place update', (_old, now) => now && now.name === itemName)
    await bot.placeBlock(below, new Vec3(0, 1, 0)).catch((e) => { if (!/did not fire within timeout/.test(e.message)) throw e })
    await orDead(placed)
    return { broke: block.name, at: { x: target.x, y: target.y, z: target.z }, placed: itemName }
  })
  await stage('inventory', async () => {
    const from = bot.inventory.slots.findIndex(s => s && s.name === placedItem) >= 0
      ? bot.inventory.slots.findIndex(s => s && s.name === placedItem)
      : 36
    if (!bot.inventory.slots[from]) {
      const Item = require('prismarine-item')(bot.registry)
      await bot.creative.setInventorySlot(from, new Item(bot.registry.itemsByName.dirt.id, 1))
    }
    const to = 9
    await bot.moveSlotItem(from, to)
    await sleep(1000) // a refused click comes back as a slot update that undoes it
    const now = bot.inventory.slots[to]
    if (!now) throw new Error(`slot ${to} is empty after the move`)
    if (bot.inventory.slots[from]) throw new Error(`slot ${from} still holds ${bot.inventory.slots[from].name}`)
    return { from, to, item: now.name }
  })

  await stage('stay', async () => {
    // Idle, as a player who stops to look around: the server's keep-alives must be answered and
    // nothing may end the connection.
    let keepAlives = 0
    const onKeepAlive = () => { keepAlives++ }
    client.on('keep_alive', onKeepAlive)
    try {
      await orDead(sleep(stayMs))
    } finally {
      client.off('keep_alive', onKeepAlive)
    }
    if (stayMs >= KEEP_ALIVE_MS && keepAlives === 0) throw new Error(`no keep-alive in ${stayMs} ms`)
    const p = bot.entity.position
    return { ms: stayMs, keepAlives, position: { x: p.x, y: p.y, z: p.z }, health: bot.health }
  }, stayMs + timeoutMs)
  let left = false
  await stage('leave', async () => {
    bot.quit('done')
    await withTimeout(ended, timeoutMs, 'the connection to close')
    left = true
    if (report.kicked) throw new Error(`kicked: ${report.kicked}`)
    return { ended: report.ended }
  })

  report.parseErrors = parseProblems.slice()
  report.ok = !failed && report.stages.length > 0 && report.stages.every(s => s.ok) && report.parseErrors.length === 0 && report.handlerErrors.length === 0
  if (!left) {
    try { bot.quit('done') } catch {}
    await Promise.race([ended, sleep(2000)])
  }
  tracked = null
  return report
}
