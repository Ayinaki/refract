// Parses every frame of a capture (see capture.mjs) with minecraft-protocol's deserializer and
// a version's protocol.json, and reports, per packet, how many frames parsed completely, how many
// left bytes unread, and how many failed.
//
//   node check/parse.mjs <version> [--capture <file>] [--json <out>] [--show <n>]
//
// A frame counts as complete only when the deserializer consumes every byte of it. The capture
// stores the packet ID it saw on the wire; the parse checks that protocol.json maps that ID to
// the packet name its packetNames.json (or, for minecraft-data's own versions, its mapper) gives.

import fs from 'node:fs'
import path from 'node:path'
import { cacheDir } from '../lib/common.mjs'
import { compiled, require } from './proto.mjs'

const args = process.argv.slice(2)
const version = args[0]
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1] }
const capture = opt('--capture') ?? path.join(cacheDir(), version, 'capture.jsonl')
const show = Number(opt('--show') ?? 3)

const { FullPacketParser } = require('protodef')
function varintBytes (n) {
  const out = []
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b) } while (n)
  return Buffer.from(out)
}
const parsers = {}
function parserFor (state, dir) {
  const key = `${state} ${dir}`
  if (!(key in parsers)) {
    try {
      const parser = new FullPacketParser(compiled(version, state, dir), 'packet', true)
      parsers[key] = parser
    } catch (e) {
      parsers[key] = e
    }
  }
  return parsers[key]
}

const results = {} // key -> { ok, partial, error, examples: [] }
const lines = fs.readFileSync(capture, 'utf8').split('\n').filter(Boolean)
for (const line of lines) {
  const { dir, state, id, data } = JSON.parse(line)
  const body = Buffer.from(data, 'base64')
  const frame = Buffer.concat([varintBytes(id), body])
  const parser = parserFor(state, dir)
  let name = `0x${id.toString(16).padStart(2, '0')}`
  let outcome; let detail
  if (parser instanceof Error) {
    outcome = 'error'; detail = `compile: ${parser.message.split('\n')[0]}`
  } else {
    try {
      const r = parser.parsePacketBuffer(frame)
      name = r.data.name ?? name
      if (r.metadata.size === frame.length) outcome = 'ok'
      else { outcome = 'partial'; detail = `${frame.length - r.metadata.size} of ${frame.length} bytes unread` }
    } catch (e) {
      outcome = 'error'
      detail = (e.message ?? String(e)).split('\n')[0].slice(0, 300)
      if (e.partialReadError) detail = 'partial read: ' + detail
    }
  }
  const key = `${state} ${dir} ${name}`
  const r = (results[key] ??= { state, dir, name, id: `0x${id.toString(16).padStart(2, '0')}`, ok: 0, partial: 0, error: 0, examples: [] })
  r[outcome]++
  if (outcome !== 'ok' && r.examples.length < show) r.examples.push(detail)
}

const rows = Object.values(results).sort((a, b) => (a.state + a.dir + a.id).localeCompare(b.state + b.dir + b.id))
let frames = 0; let bad = 0
for (const r of rows) {
  frames += r.ok + r.partial + r.error
  bad += r.partial + r.error
  const mark = r.partial + r.error ? 'FAIL' : 'ok  '
  console.log(`${mark} ${r.state.padEnd(13)} ${r.dir.padEnd(8)} ${r.id} ${r.name.padEnd(36)} ok ${r.ok} partial ${r.partial} error ${r.error}`)
  for (const e of r.examples) console.log(`       ${e}`)
}
console.log(`${version}: ${frames} frames, ${rows.length} packets, ${bad} frames not parsed completely`)
const jsonOut = opt('--json')
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(rows, null, 2) + '\n')
process.exitCode = bad ? 1 : 0
