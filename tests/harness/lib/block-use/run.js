// Players of one version place and click blocks on a server with Refract, while a 26.4.1 client looks
// on and says what became of each. The same clicks by a 26.4.1 player are what it should have been.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { readFacts } from '../../../../tools/blocks/table.mjs'
import { properties } from '../accuracy.js'
import { startCalcite } from '../backend.js'
import { portsFor } from '../ports.js'
import { targetData } from '../registry-audit.js'
import { faultLines, pluginConfig } from '../survival/diagnostics.js'
import { PACKS_OFF } from '../survival/packs.js'
import { driverFor } from '../survival/run.js'
import { ModernDriver } from '../survival/driver-modern.js'
import { ServerView } from '../survival/server.js'
import { slowRelay } from '../survival/latency.js'
import { loadVersion } from '../versions.js'
import { aim, middle } from './aim.js'
import { ground, wall } from './plan.js'

const Y = -60
// A held use button clicks every four ticks.
const NEXT_CLICK = 200
const SETTLE = 200
const APART = 16
/** Where the clicks of one round go, from the player, with the side that faces them. */
const SIDES = { north: { x: 0, z: -2, facing: 'south' }, east: { x: 2, z: 0, facing: 'west' }, south: { x: 0, z: 2, facing: 'north' }, west: { x: -2, z: 0, facing: 'east' } }
const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' }
// How many quarter turns to the right bring each side to the east.
const TURNS = { north: 1, east: 0, south: 3, west: 2 }
const ROUND = ['north', 'east', 'south', 'west']
// The `rotation` that faces the player on each side.
const FACES = { north: '0', east: '4', south: '8', west: '12' }
const id = p => `${p.x},${p.y},${p.z}`
const plus = (p, x, y, z) => ({ x: p.x + x, y: p.y + y, z: p.z + z })
const at = p => `${p.x} ${p.y} ${p.z}`

const server = targetData(loadVersion(779))
const rows = new Map(server.blockRows.map(b => [b.name, b]))
const names = []
for (const b of server.blockRows) {
  for (let s = b.minStateId; s <= b.maxStateId; s++) {
    const props = Object.entries(properties(b, s))
    names[s] = b.name + (props.length ? `[${props.map(([k, v]) => `${k}=${v}`).join(',')}]` : '')
  }
}
const stackSize = new Map(server.itemRows.map(i => [i.name, i.stackSize]))

/** The state to set for a block so that it faces the player on `side`, with what it hangs or stands on. */
export function setup (block, state, side) {
  const row = rows.get(block)
  const props = Object.fromEntries((/\[(.*)\]/.exec(state)?.[1] ?? '').split(',').filter(Boolean).map(s => s.split('=')))
  const facing = row.states.find(s => s.name === 'facing')
  if (facing && !props.facing) props.facing = block === 'cocoa' ? OPPOSITE[SIDES[side].facing] : SIDES[side].facing
  if (block === 'cocoa') props.age ??= '1'
  // The front of a sign: up to 1.19.4 a player can't write on the back.
  if (row.states.some(s => s.name === 'rotation')) props.rotation ??= FACES[side]
  const text = p => Object.keys(p).length ? `${block}[${Object.entries(p).map(([k, v]) => `${k}=${v}`).join(',')}]` : block
  const half = row.states.find(s => s.name === 'half' && s.values?.includes('lower'))
  if (half) return { low: text({ ...props, half: 'lower' }), high: text({ ...props, half: 'upper' }) }
  if (row.states.some(s => s.name === 'part')) return { low: text({ ...props, facing: OPPOSITE[SIDES[side].facing], part: 'foot' }), behind: text({ ...props, facing: OPPOSITE[SIDES[side].facing], part: 'head' }) }
  return { low: text(props) }
}
/** A state turned so that what the player on `side` sees is what one looking east sees, with its properties in order. */
export function turned (state, side) {
  const [, name, text] = /^([^[]*)(?:\[(.*)\])?$/.exec(state)
  if (!text) return state
  const n = TURNS[side]
  const turn = w => ROUND.includes(w) ? ROUND[(ROUND.indexOf(w) + n) % 4] : w
  const words = v => {
    const all = v.split('_').map(turn)
    // Rails name north and south before east and west.
    return (all.length === 2 && all.every(w => ROUND.includes(w)) ? all.sort((a, b) => 'nsew'.indexOf(a[0]) - 'nsew'.indexOf(b[0])) : all).join('_')
  }
  const props = text.split(',').map(p => p.split('=')).map(([k, v]) => [turn(k), k === 'rotation' ? String((Number(v) + 4 * n) % 16) : k === 'axis' && v !== 'y' && n % 2 ? (v === 'x' ? 'z' : 'x') : words(v)])
  return `${name}[${props.sort(([a], [b]) => a < b ? -1 : 1).map(p => p.join('=')).join(',')}]`
}
/** A state without what depends on chance, on the light or on who walks by. */
export const settled = state => {
  if (/^(?:weeping_vines|twisting_vines|cave_vines|kelp)\[/.test(state)) return state.replace(/age=\d+/, 'age=0')
  if (/^(?:daylight_detector|(?:calibrated_)?sculk_sensor)\[/.test(state)) return state.replace(/power=\d+/, 'power=0').replace(/phase=\w+/, 'phase=inactive')
  return state
}
const hangs = block => /(?:_hanging_sign|spore_blossom|^weeping_vines|^cave_vines|pale_hanging_moss|hanging_roots)/.test(block) && !/_wall_hanging_sign$/.test(block)

class Player {
  constructor (world, n) {
    const { wide } = world
    Object.assign(this, world, { n, name: `Placer${n}`, home: { x: 8 + n % wide * APART, y: Y, z: 8 + Math.floor(n / wide) * APART }, round: 0, seen: [], heard: [] })
  }

  async join () {
    const { protocol, port, logDir, traced, report, log } = this
    const driver = this.driver = new (driverFor(protocol))({ port, protocol, username: this.name, trace: traced ? path.join(logDir, `${this.name}.txt`) : null, report, log })
    const observe = driver.observe
    driver.observe = (name, data) => {
      this.see(name, data)
      return observe.call(driver, name, data)
    }
    await driver.connect(60000)
    this.command(`gamemode survival ${this.name}`)
    this.command(`effect give ${this.name} minecraft:resistance infinite 255 true`)
    await this.back()
    await driver.select(0)
  }

  see (name, data) {
    if (name === 'block_change') this.seen.push(this.server(data.location))
    if (name === 'multi_block_change') {
      if (data.chunkCoordinates?.y !== undefined) for (const n of data.records) this.seen.push(this.server({ x: data.chunkCoordinates.x * 16 + ((Number(n) >> 8) & 15), y: data.chunkCoordinates.y * 16 + (Number(n) & 15), z: data.chunkCoordinates.z * 16 + ((Number(n) >> 4) & 15) }))
      else for (const r of data.records) this.seen.push(this.server({ x: data.chunkX * 16 + (r.horizontalPos >> 4), y: r.y, z: data.chunkZ * 16 + (r.horizontalPos & 15) }))
    }
    if (name === 'acknowledge_player_digging') this.acknowledged = data.sequenceId ?? data.sequence
    // The chest clicked before, or the next player's, is no answer to this click.
    if (/^(?:block_action|open_sign_entity|open_book)$/.test(name) && (!data.location || this.server(data.location) === this.aimed)) this.heard.push(name)
  }

  server (p) { return id({ x: p.x, y: p.y - (this.driver.lift ?? 0), z: p.z }) }

  async back () {
    const { home } = this
    this.command(`tp ${this.name} ${home.x}.5 ${home.y} ${home.z}.5 0 0`)
    await this.until(() => { const p = this.driver.position(); return p && Math.hypot(p.x - home.x - 0.5, p.y - home.y, p.z - home.z - 0.5) < 0.01 && this.driver.block(plus(home, 0, -1, 0)) }, 15000)
    await sleep(300)
  }

  async until (ready, ms) {
    for (const deadline = Date.now() + ms; ; await sleep(20)) {
      this.driver.alive()
      if (ready()) return true
      if (Date.now() > deadline) return false
    }
  }

  outline (pos) {
    const block = this.driver.block(pos)
    return (block && this.facts.get(block.state)?.aim) || []
  }

  /** Clears the place, puts `blocks` there and `held` in the hand, and waits for the client to have it all. */
  async prepare (blocks, held, floor = 'grass_block', water = false) {
    const { home } = this
    const p = this.driver.position()
    if (Math.hypot(p.x - home.x - 0.5, p.y - home.y, p.z - home.z - 0.5) > 0.05) await this.back()
    const box = (y1, y2, r = 5) => `${home.x - r} ${home.y + y1} ${home.z - r} ${home.x + r} ${home.y + y2} ${home.z + r}`
    this.command(`fill ${box(0, 4)} minecraft:air strict`)
    this.command(`fill ${box(-1, -1)} minecraft:${floor}`)
    if (water) {
      this.command(`fill ${box(0, 0)} minecraft:stone`)
      this.command(`fill ${box(0, 0, 4)} minecraft:water`)
    }
    for (const [pos, block] of blocks) this.command(`setblock ${at(pos)} minecraft:${block} strict`)
    this.held = held
    await this.give()
    // The one who looks on is to have it too, or it would count as what the clicks did.
    const mark = plus(this.home, 7, -1, 7)
    const block = this.round % 2 ? 'stone' : 'dirt'
    this.command(`setblock ${at(mark)} minecraft:${block}`)
    if (!await this.until(() => names[this.watcher.world.changes.get(id(mark))] === block, 5000)) throw new Error('the one who looks on never saw the place')
    await sleep(120)
    // Farmland is lower than the ground that takes its place, and a bot sinks into that.
    if (home.y - this.driver.position().y > 0.1) await this.back()
    this.touched = new Set()
  }

  /** Puts the item in the hand and waits for the client to have it, and with it all that came before. */
  async give () {
    const { held } = this
    this.command(`item replace entity ${this.name} hotbar.0 with minecraft:${held ?? 'air'} ${held ? Math.min(10, stackSize.get(held)) : 1}`)
    const mark = this.round++ % 60 + 2
    this.command(`item replace entity ${this.name} hotbar.8 with minecraft:paper ${mark}`)
    if (!await this.until(() => this.count(44) === mark, 5000)) throw new Error('the place never reached the client')
    this.given = this.item()
  }

  count (slot = 36) {
    const s = this.driver.slots()[slot]
    return s?.itemCount ?? s?.count ?? 0
  }

  item () {
    const s = this.driver.slots()[36]
    return s?.itemId ?? s?.blockId ?? s?.type
  }

  /** One click at a point. Returns what the client sent and what came back. */
  async click (to) {
    const { driver, home, protocol } = this
    const feet = driver.position()
    const hit = to && aim(feet, to, p => this.outline(p))
    if (!hit) return { hit: null }
    this.seen = []
    this.heard = []
    const had = this.count()
    const { pos, face, cursor, yaw, pitch } = hit
    this.aimed = id(pos)
    const old = protocol < 315
    const scale = v => old ? Math.trunc(v * 16) : v
    let sequence
    if (driver instanceof ModernDriver) {
      driver.move = { yaw, pitch }
      await sleep(60)
      sequence = ++driver.serial
      driver.send('block_place', { hand: 'main_hand', location: pos, direction: face, cursorX: cursor.x, cursorY: cursor.y, cursorZ: cursor.z, insideBlock: false, worldBorderHit: false, sequence })
      driver.wave()
    } else {
      await driver.lookAtPoint(to)
      // The bot says where it looks in its next tick, and the server turns the block by what it was told last.
      await driver.bot.waitForTicks(1)
      // A busy machine can leave that tick out.
      driver.wire.write('look', { yaw, pitch, onGround: true, flags: { onGround: true, hasHorizontalCollision: false } })
      sequence = protocol >= 759 ? driver.sequence() : 0
      const held = driver.bot.heldItem
      driver.wire.write('block_place', {
        location: driver.toClient(pos), direction: face, hand: 0, heldItem: driver.Item.toNotch(held), cursorX: scale(cursor.x), cursorY: scale(cursor.y), cursorZ: scale(cursor.z),
        insideBlock: false, worldBorderHit: false, sequence
      })
      driver.bot.swingArm()
    }
    const step = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]][face]
    const next = plus(pos, ...step)
    // A client puts its own guess at one of these two, and goes by the server's word for them.
    const [answered] = await Promise.all([
      this.until(() => protocol >= 759 ? this.acknowledged >= sequence : this.seen.includes(id(pos)) && this.seen.includes(id(next)), 1500 + (this.latency ?? 0)),
      sleep(NEXT_CLICK + (this.latency ?? 0))
    ])
    const out = { hit: `${pos.x - home.x},${pos.y - home.y},${pos.z - home.z} ${face} ${cursor.x.toFixed(2)},${cursor.y.toFixed(2)},${cursor.z.toFixed(2)}`, answered }
    const { screen } = driver
    if (screen) {
      out.window = true
      driver.closeWindow()
      await sleep(100)
    }
    out.spent = had - this.count()
    if (this.heard.length) out.heard = [...new Set(this.heard)].sort().join(' ')
    return out
  }

  /** The states the server has now where something changed since `prepare`, by place from the player. */
  changes () {
    const { world } = this.watcher
    const out = {}
    for (const p of this.touched) {
      const [x, y, z] = p.split(',').map(Number)
      const state = world.changes.get(p)
      const key = `${x - this.home.x},${y - this.home.y},${z - this.home.z}`
      // How far water, and the bubbles in it, have come by now is a matter of time.
      if (state !== undefined && this.before.get(p) !== state && !/^(?:(?:water|lava)\[level=(?!0)|bubble_column)/.test(names[state])) out[key] = settled(names[state])
      // The onlooker saw a button change, and it has gone back by itself.
      else if (/_button\[.*powered=false/.test(names[state])) out[key] = settled(names[state].replace('powered=false', 'powered=true'))
    }
    return out
  }

  /** What the client shows at those places, by state number. */
  shown (changes) {
    return Object.fromEntries(Object.keys(changes).map(k => [k, this.driver.block(plus(this.home, ...k.split(',').map(Number)))?.state]))
  }

  remember () {
    const { world } = this.watcher
    this.before = new Map()
    for (let y = -2; y <= 5; y++) for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) { const p = plus(this.home, x, y, z); this.before.set(id(p), world.changes.get(id(p)) ?? this.watcher.block(p)?.state) }
  }
}

// Where `place` puts something, whatever the height.
const PLACED = /^(?:1,-?\d,-1|2,-?\d,0|0,-?\d,2|-2,-?\d,0)$/

/** Places one item on the ground, on two walls and on a ceiling, once more on itself, and close by. */
async function place (player, { item, block, water }) {
  const { home } = player
  const beside = wall(block) ?? 'stone'
  await player.prepare([[plus(home, 3, 0, 0), beside], [plus(home, 0, 0, 3), beside], [plus(home, -2, 2, 0), 'stone']], item, ground(block) ?? 'grass_block', water)
  player.remember()
  const clicks = {}
  const point = (x, y, z) => ({ x: home.x + x, y: home.y + y, z: home.z + z })
  // Not along a diagonal, where the way the player faces is a matter of rounding.
  clicks.near = await player.click(point(1.75, 0, -0.25))
  clicks.floor = await player.click(point(0.5, 0, -1.5))
  clicks.high = await player.click(point(3, 0.75, 0.5))
  clicks.low = await player.click(point(0.5, 0.25, 3))
  clicks.ceiling = await player.click(point(-1.5, 2, 0.5))
  const there = plus(home, 0, 0, -2)
  const boxes = player.outline(there)
  clicks.again = await player.click(boxes.length ? middle(there, boxes) : null)
  await sleep(SETTLE)
  const changes = player.changes()
  for (const [k, state] of Object.entries(changes)) {
    // The next player's dragon egg, one that jumped away from a click, and how much of the water a sponge took is back.
    if ((state.startsWith('dragon_egg') && !(block === 'dragon_egg' && PLACED.test(k))) || (state === 'air' && block === 'sponge')) delete changes[k]
  }
  return { clicks, changes, shown: player.shown(changes), left: player.count() }
}

/** Clicks up to four blocks with one item in the hand, one on each side of the player. */
async function use (player, { held, blocks }) {
  const { home } = player
  const sides = Object.keys(SIDES)
  const set = []
  const targets = blocks.map(({ block, state }, n) => {
    const side = sides[n]
    const { x, z, facing } = SIDES[side]
    const pos = plus(home, x, 0, z)
    const back = plus(pos, Math.sign(x), 0, Math.sign(z))
    const { low, high, behind } = setup(block, state, side)
    set.push([plus(pos, 0, -1, 0), ground(block) ?? 'grass_block'])
    if (behind) set.push([back, behind])
    else if (!hangs(block)) set.push([back, wall(block) ?? 'stone'])
    if (hangs(block)) set.push([plus(pos, 0, 1, 0), 'stone'])
    set.push([pos, low])
    if (high) set.push([plus(pos, 0, 1, 0), high])
    return { key: `${block}${state}|${held ?? 'hand'}`, block, pos, side, facing }
  })
  await player.prepare(set, held)
  player.remember()
  const out = []
  for (const t of targets) {
    // An empty bucket, which may look the same, no more of it, or a plant out of a pot in an empty hand: the next click is to be like the first.
    if (held ? /bucket|bottle/.test(held) || !player.count() || player.item() !== player.given : player.count()) await player.give()
    const boxes = player.outline(t.pos)
    const click = await player.click(boxes.length ? middle(t.pos, boxes) : null)
    out.push({ key: t.key, side: t.side, start: turned(names[player.before.get(id(t.pos))] ?? '', t.side), click })
  }
  await sleep(SETTLE)
  const changes = player.changes()
  const shown = player.shown(changes)
  for (const [k, state] of Object.entries(changes)) {
    const [x, y, z] = k.split(',').map(Number)
    const egg = targets.findIndex(t => t.block === 'dragon_egg')
    // A dragon egg jumps away, as far as the next player.
    if (state.startsWith('dragon_egg') && egg < 0) continue
    const near = state.startsWith('dragon_egg') ? egg : targets.map((t, n) => ({ n, d: Math.hypot(t.pos.x - player.home.x - x, t.pos.z - player.home.z - z) })).sort((a, b) => a.d - b.d)[0].n
    const { pos } = targets[near]
    // From the block, along the line from the player, so the four sides give the same.
    const [dx, dy, dz] = [x + home.x - pos.x, y, z + home.z - pos.z]
    const along = { north: [-dz, dx], south: [dz, -dx], east: [dx, dz], west: [-dx, -dz] }[targets[near].side]
    ;(out[near].changes ??= {})[`${along[0]},${dy},${along[1]}`] = turned(state, targets[near].side)
    ;(out[near].shown ??= {})[`${along[0]},${dy},${along[1]}`] = shown[k]
  }
  return out
}

/**
 * Plays `rounds`, `{ kind: 'place' | 'use', … }`, with `players` clients of `protocol`. Returns a
 * map from the case's name to what happened. `facts` has the outlines this version's blocks have. `traced`
 * writes every packet of every player, which is gigabytes for all blocks. `again` is given the map and
 * says which rounds to play once more, by at most eight players: a server that stood still for a moment
 * gives other answers than one that didn't.
 */
export async function runBlockUse ({ protocol, rounds, players = 8, plugin, calcite, task, logDir, facts, latency = 0, traced = false, again = () => [], log = () => {} }) {
  fs.mkdirSync(logDir, { recursive: true })
  const ports = portsFor(task)
  const report = { protocol, parseErrors: [], handlerErrors: [], faults: [], problems: [], results: {} }
  const backend = await startCalcite({
    port: ports.backend, calcite, plugin, gamemode: 'survival', properties: { 'max-players': players + 1, difficulty: 'peaceful', 'spawn-protection': 0, 'view-distance': 6, 'simulation-distance': 6 },
    copyLogTo: path.join(logDir, 'backend.log'), pluginConfig: pluginConfig({ username: 'Placer0' }) + PACKS_OFF
  })
  let relay
  const all = []
  const watcher = new ModernDriver({ port: backend.port, protocol: 779, username: 'Watcher', trace: traced ? path.join(logDir, 'Watcher.txt') : null, report: { parseErrors: report.parseErrors, handlerErrors: report.handlerErrors }, log })
  try {
    const shared = new ServerView(backend, 'Watcher')
    for (const rule of ['spawn_mobs false', 'random_tick_speed 0', 'advance_time false', 'advance_weather false', 'tnt_explodes false', 'block_drops false', 'entity_drops false']) await shared.order(`gamerule minecraft:${rule}`)
    await shared.order('time set noon')
    if (latency) relay = await slowRelay({ port: ports.spare[0], target: backend.port, rtt: latency })
    await watcher.connect(60000)
    backend.command('gamemode spectator Watcher')
    // In a square, so that the one who looks on sees all of them.
    const wide = Math.ceil(Math.sqrt(players))
    backend.command(`tp Watcher ${wide * APART / 2} ${Y + 12} ${wide * APART / 2}`)
    const seen = watcher.observe
    watcher.observe = (name, p) => {
      const own = place => { for (const a of all) if (Math.abs(place.x - a.home.x) <= 5 && Math.abs(place.z - a.home.z) <= 5) a.touched?.add(id(place)) }
      if (name === 'block_change') own(p.location)
      if (name === 'multi_block_change') for (const n of p.records) own({ x: p.chunkCoordinates.x * 16 + ((n >> 8) & 15), y: p.chunkCoordinates.y * 16 + (n & 15), z: p.chunkCoordinates.z * 16 + ((n >> 4) & 15) })
      return seen.call(watcher, name, p)
    }
    for (let n = 0; n < players; n++) all.push(new Player({ protocol, port: relay?.port ?? backend.port, logDir, report, log, command: backend.command, watcher, facts, latency, traced, wide }, n))
    for (const p of all) await p.join()
    let done = 0
    const play = (these, waiting = [...these]) => all.slice(0, these === rounds ? all.length : 8).map(async player => {
      while (waiting.length) {
        const round = waiting.shift()
        try {
          if (round.kind === 'place') report.results[`place ${round.item}${round.water ? ' in water' : ''}`] = await place(player, round)
          else for (const { key, ...r } of await use(player, round)) report.results[`use ${key}`] = r
        } catch (e) {
          report.problems.push(`${JSON.stringify(round)}: ${e.message}`)
          if (player.driver.ended) {
            await sleep(1000)
            await player.join()
          }
        }
        if (++done % 100 === 0) log(`${done} of ${rounds.length}`)
      }
    })
    await Promise.all(play(rounds))
    const more = again(report.results)
    if (more.length) {
      log(`${more.length} once more`)
      report.first = { problems: report.problems, results: { ...report.results } }
      report.problems = []
      await Promise.all(play(more))
    }
  } finally {
    for (const p of all) await p.driver?.quit().catch(() => {})
    await watcher.quit().catch(() => {})
    await backend.stop()
    await relay?.close()
  }
  const lines = backend.proc.lines
  for (const p of all) report.faults.push(...faultLines(lines, p.name))
  report.refusedCommands = [...new Set(lines.filter(l => /<--\[HERE\]|Incorrect argument|Unknown or incomplete|Unknown block|Unknown item/.test(l)))].slice(0, 20)
  return report
}

export { readFacts }
