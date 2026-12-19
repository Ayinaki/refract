// Packet streams to feed translators: real packets where we have them, synthesized ones for the
// rest. See docs/dev/TESTING.md, "fixtures".

import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { cacheRoot, fixturesRoot } from './paths.js'
import { loadVersion, toProtocol } from './versions.js'
import { normState, normBound, packetTable, parsePacket } from './protocol.js'
import { frame, splitFrames } from './framing.js'
import { synthPacket } from './synth.js'
import { extractTgz } from './tar.js'

/** PrismarineJS/minecraft-packets, as published on npm. Fetched on demand, never installed. */
export const MINECRAFT_PACKETS = 'minecraft-packets@1.9.0'

function recordedRoot () {
  return path.join(cacheRoot(), 'minecraft-packets')
}

/**
 * Downloads minecraft-packets into the cache once, keeping only the raw packets. Returns the
 * folder holding `<game version>/from-server/<packet>/<n>.raw`.
 */
export function ensureRecorded ({ quiet = false } = {}) {
  const root = recordedRoot()
  const data = path.join(root, 'package', 'minecraft-packets', 'data', 'pc')
  const stamp = path.join(root, `${MINECRAFT_PACKETS}.done`)
  if (fs.existsSync(stamp)) return data
  fs.mkdirSync(root, { recursive: true })
  if (!quiet) process.stderr.write(`fetching ${MINECRAFT_PACKETS} into ${root}\n`)
  // One command string: npm is a .cmd script on Windows, which only a shell runs.
  const out = execSync(`npm pack ${MINECRAFT_PACKETS} --pack-destination "${root}" --silent`, { cwd: root, encoding: 'utf8' })
    .trim().split(/\r?\n/).pop()
  const tgz = path.join(root, out)
  extractTgz(tgz, root, p => /\/data\/pc\/[^/]+\/from-server\/[^/]+\/\d+\.raw$/.test(p))
  fs.rmSync(tgz, { force: true })
  fs.writeFileSync(stamp, '')
  return data
}

/** The minecraft-packets versions and the protocol each is, without downloading. */
export const RECORDED_VERSIONS = ['1.8.8', '1.9.4', '1.10.2', '1.11.2', '1.12.2', '1.13.2', '1.14.4', '1.15.2', '1.16.5',
  '1.17.1', '1.18.2', '1.19', '1.19.2', '1.19.3', '1.19.4', '1.20.1']

/**
 * Real packets recorded from vanilla servers for a protocol: play, clientbound only.
 * Returns `[{ name, payload, ref }]` in a fixed order (by name, then by recording number).
 */
export function recordedPackets (protocol, state, direction) {
  if (state !== 'play' || direction !== 'toClient') return []
  const gv = RECORDED_VERSIONS.find(v => toProtocol(v) === protocol)
  if (!gv) return []
  const dir = path.join(ensureRecorded(), gv, 'from-server')
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const name of fs.readdirSync(dir).sort()) {
    const files = fs.readdirSync(path.join(dir, name)).filter(f => f.endsWith('.raw'))
      .sort((a, b) => parseInt(a) - parseInt(b))
    for (const f of files) out.push({ name, payload: fs.readFileSync(path.join(dir, name, f)), ref: `minecraft-packets/${gv}/${name}/${f}` })
  }
  return out
}

/**
 * Packets that move the connection to another state, by minecraft-data's names. A translator
 * that follows them (xlate does) reads every packet after one in the new state, so synthesized
 * streams put them last.
 */
export const STATE_CHANGERS = {
  toClient: { login: ['success'], configuration: ['finish_configuration'], play: ['start_configuration'] },
  toServer: { handshaking: ['set_protocol'], login: ['login_acknowledged'], configuration: ['finish_configuration'], play: ['configuration_acknowledged'] }
}

/** Committed captures: tests/fixtures/<protocol>/capture/<state>-<bound>.bin */
export function capturePath (protocol, state, bound) {
  return path.join(fixturesRoot(), String(protocol), 'capture', `${state}-${bound}.bin`)
}

export function capturedPackets (protocol, state, direction) {
  const bound = direction === 'toClient' ? 'clientbound' : 'serverbound'
  const file = capturePath(protocol, state, bound)
  if (!fs.existsSync(file)) return []
  return splitFrames(fs.readFileSync(file)).map((f, i) => ({ name: null, payload: Buffer.from(f.payload), ref: `capture/${state}-${bound}.bin#${i}` }))
}

/**
 * Builds a fixture stream. `source`:
 * - `auto`: real packets (capture, then recorded), then one synthesized packet for each packet
 *   type the real ones don't cover;
 * - `real`: capture and recorded packets only;
 * - `recorded`, `capture`, `synth`: that source only.
 * Every packet is validated before it is written; one that doesn't parse is reported and left out.
 * Synthesized packets that change the state (STATE_CHANGERS) come last, after every repetition.
 */
export function buildFixture ({ version, state, bound, source = 'auto', seed = 1, perPacket = 1, maxReal = 0 }) {
  const v = loadVersion(version)
  const st = normState(state)
  const dir = normBound(bound)
  const table = packetTable(v, st, dir)
  const entries = []
  const rejected = []
  const add = (p, src) => {
    const r = parsePacket(v, st, dir, p.payload)
    if (r.parsed && r.consumed) entries.push({ name: r.name, id: r.id, source: src, ref: p.ref, payload: p.payload })
    else rejected.push({ name: r.name ?? p.name, source: src, ref: p.ref, error: r.error })
  }
  const real = []
  if (['auto', 'real', 'capture'].includes(source)) real.push(...capturedPackets(v.protocol, st, dir).map(p => [p, 'capture']))
  if (['auto', 'real', 'recorded'].includes(source)) real.push(...recordedPackets(v.protocol, st, dir).map(p => [p, 'recorded']))
  const limited = maxReal > 0 ? limitPerName(real, maxReal, v, st, dir) : real
  for (const [p, src] of limited) add(p, src)
  const failures = []
  if (['auto', 'synth'].includes(source)) {
    const have = new Set(entries.map(e => e.name))
    const changers = STATE_CHANGERS[dir]?.[st] ?? []
    const byId = [...table.byId.keys()].sort((a, b) => a - b)
    const groups = [byId.filter(id => !changers.includes(table.byId.get(id))), byId.filter(id => changers.includes(table.byId.get(id)))]
    for (const ids of groups) {
      for (let k = 0; k < perPacket; k++) {
        for (const id of ids) {
          const name = table.byId.get(id)
          if (source === 'auto' && have.has(name)) continue
          const p = synthPacket(v, st, dir, name, `${seed}/${k}`)
          if (p.payload) entries.push({ name, id, source: 'synth', ref: `seed ${seed}/${k}`, payload: p.payload })
          else failures.push({ name, error: p.error })
        }
      }
    }
  }
  const stream = Buffer.concat(entries.map(e => frame(e.payload)))
  const covered = new Set(entries.map(e => e.name))
  const manifest = {
    version: { protocol: v.protocol, gameVersion: v.gameVersion, source: v.source, data: v.dataName },
    state: st,
    bound: dir === 'toClient' ? 'clientbound' : 'serverbound',
    source,
    seed,
    packets: entries.map((e, index) => ({ index, id: e.id, name: e.name, source: e.source, ref: e.ref, size: e.payload.length })),
    missing: [...table.byName.keys()].filter(n => !covered.has(n)),
    rejected,
    synthFailures: failures
  }
  return { stream, manifest }
}

// At most `n` real packets of each name, keeping the first ones.
function limitPerName (real, n, v, st, dir) {
  const counts = new Map()
  const out = []
  for (const item of real) {
    const r = parsePacket(v, st, dir, item[0].payload)
    const k = r.name ?? '?'
    const c = counts.get(k) ?? 0
    if (c < n) out.push(item)
    counts.set(k, c + 1)
  }
  return out
}

/** Where `fixtures` writes generated streams: tests/fixtures/<protocol>/gen/ (gitignored). */
export function genPath (protocol, state, bound, source) {
  return path.join(fixturesRoot(), String(protocol), 'gen', `${state}-${bound}.${source}.bin`)
}
