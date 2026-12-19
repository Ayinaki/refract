// Real clientbound 26.4.1 traffic from Calcite, recorded by Calcite's own protocol bot.
//
// Calcite's test rig has a bot (`src/rig/session.calx`, MIT) that joins as a 26.4.1 client, runs
// a scenario and writes down every packet the server sends: per packet, its state's number
// (handshake 0, status 1, login 2, configuration 3, play 4: checked against what the server sends
// in each, since the bot's own comment names another order), its length as 4 bytes big-endian, then its ID and fields, decompressed; a
// record with state 255 is a text mark. We build that bot from $REF/calcite, run it against a
// throwaway backend and convert its record into xlate framing, one file per state.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { cacheRoot, refRoot } from './paths.js'
import { frame } from './framing.js'
import { startProcess } from './proc.js'

export const RECORD_STATES = ['handshake', 'status', 'login', 'configuration', 'play']

/** Parses the session bot's record into `[{ state, payload }]` and `[{ mark }]` entries. */
export function parseSessionRecord (buf) {
  const out = []
  let pos = 0
  while (pos + 5 <= buf.length) {
    const st = buf[pos]
    const len = buf.readUInt32BE(pos + 1)
    const body = buf.subarray(pos + 5, pos + 5 + len)
    if (body.length < len) throw new Error(`session record truncated at offset ${pos}`)
    if (st === 255) out.push({ mark: body.toString('utf8') })
    else {
      const state = RECORD_STATES[st]
      if (!state) throw new Error(`unknown state ${st} at offset ${pos}`)
      out.push({ state, payload: Buffer.from(body) })
    }
    pos += 5 + len
  }
  return out
}

/**
 * Vanilla's packet names for 26.4.1 by state and bound, read from Calcite's generated
 * `src/protocol/ids.calx` (its lists are in ID order). These are vanilla registry names, such as
 * `level_chunk_with_light`, not minecraft-data names.
 */
export function calciteNames (calciteSrc = path.join(refRoot() ?? '', 'calcite')) {
  const file = path.join(calciteSrc, 'src', 'protocol', 'ids.calx')
  if (!fs.existsSync(file)) return null
  const text = fs.readFileSync(file, 'utf8')
  const names = {}
  const stateRe = /State\.(\w+) => \{([\s\S]*?)\n {8}\}/g
  let m
  while ((m = stateRe.exec(text))) {
    const state = m[1].toLowerCase()
    const lists = [...m[2].matchAll(/return \[(.*?)\]/g)].map(x => [...x[1].matchAll(/"([^"]+)"/g)].map(y => y[1]))
    // Each state's block returns the serverbound list inside the `if`, then the clientbound one.
    names[state] = { serverbound: lists[0] ?? [], clientbound: lists[1] ?? [] }
  }
  const pv = /PROTOCOL_VERSION: i32 = (\d+)/.exec(text)
  return { protocol: pv ? Number(pv[1]) : null, names }
}

function exeName (n) {
  return process.platform === 'win32' ? `${n}.exe` : n
}

/**
 * The session bot's executable: REFRACT_SESSION_BOT, or built once into the harness cache from
 * $REF/calcite. The sources are copied first so the build writes nothing into $REF.
 */
export function ensureSessionBot ({ log = (m) => process.stderr.write(`${m}\n`) } = {}) {
  if (process.env.REFRACT_SESSION_BOT) return process.env.REFRACT_SESSION_BOT
  const exe = path.join(cacheRoot(), 'calcite-session', exeName('session'))
  if (fs.existsSync(exe)) return exe
  const ref = refRoot()
  if (!ref) throw new Error('set REF to the reference folder (it holds the Calcite checkout the bot is built from), or REFRACT_SESSION_BOT')
  const from = path.join(ref, 'calcite')
  const src = path.join(cacheRoot(), 'calcite-src')
  log(`copying Calcite's sources to ${src}`)
  fs.rmSync(src, { recursive: true, force: true })
  fs.mkdirSync(path.join(src, 'bench'), { recursive: true })
  fs.cpSync(path.join(from, 'src'), path.join(src, 'src'), { recursive: true })
  fs.cpSync(path.join(from, 'bench', 'properties'), path.join(src, 'bench', 'properties'), { recursive: true })
  fs.copyFileSync(path.join(from, 'calx.toml'), path.join(src, 'calx.toml'))
  log('building src/rig/session.calx with calx (release)')
  fs.mkdirSync(path.dirname(exe), { recursive: true })
  execFileSync('calx', ['build', '--release', 'src/rig/session.calx', '-o', exe], { cwd: src, stdio: 'inherit', shell: false })
  return exe
}

/** Runs the session bot to the end. Resolves with `{ code, record, lines }`. */
export async function runSessionBot ({ exe, port, view = 4, scenario = 'join', recordFile, logFile, timeoutMs = 120000 }) {
  const proc = startProcess(exe, [String(port), String(view), scenario, recordFile], { logFile, label: 'session bot' })
  const timer = setTimeout(() => proc.kill(), timeoutMs)
  const r = await proc.exited
  clearTimeout(timer)
  return { code: r.code, lines: proc.lines, record: fs.existsSync(recordFile) ? fs.readFileSync(recordFile) : null }
}

/**
 * Splits a session record into per-state streams of clientbound packets, keeping at most
 * `maxChunks` chunk packets (`level_chunk_with_light`) so the committed capture stays small.
 * Returns `{ streams: { state: Buffer }, manifest }`.
 */
export function convertRecord (record, { names, maxChunks = 9 } = {}) {
  const entries = parseSessionRecord(record)
  const perState = {}
  const packets = []
  const marks = []
  let chunks = 0
  let dropped = 0
  for (const e of entries) {
    if (e.mark !== undefined) { marks.push({ before: packets.length, mark: e.mark }); continue }
    let id = 0; let shift = 0; let i = 0
    for (;;) { const b = e.payload[i++]; id |= (b & 0x7f) << shift; if (!(b & 0x80)) break; shift += 7 }
    const name = names?.[e.state]?.clientbound?.[id] ?? null
    if (name === 'level_chunk_with_light') {
      if (chunks >= maxChunks) { dropped++; continue }
      chunks++
    }
    const list = perState[e.state] ??= []
    packets.push({ state: e.state, index: list.length, id, name, size: e.payload.length })
    list.push(frame(e.payload))
  }
  const streams = {}
  for (const [st, list] of Object.entries(perState)) streams[st] = Buffer.concat(list)
  return { streams, manifest: { packets, marks, droppedChunks: dropped } }
}
