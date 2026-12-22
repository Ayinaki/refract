#!/usr/bin/env node
// What a player costs in memory. Sends what a real evening sent a 26.4.1 player (`evening.js --record`) through the engine for
// each older version, in a heap like the one Calcite gives a player, and says what the heap holds and what it has taken.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { splitFrames } from '../lib/framing.js'
import { loadVersion, toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/weigh.js --xlate <exe> --record <file.bin> [options]

  --clients <a,b,..>  default 1.8.9,1.12.2,1.16.5,1.20.1,1.21.1,1.21.8
  --times <n>         the record this many times over, as one long stay. Default 1
  --steps <n>         how many of the largest steps up to name, default 6
  --out <file.json>   the numbers after every packet's hundredth part of the record`

const MB = 1048576

/** The heap after each packet: `[[used, taken], ...]`, the first before any. */
export function weigh (xlate, protocol, stream) {
  return new Promise((resolve, reject) => {
    const child = spawn(xlate, ['--server', '779', '--client', String(protocol), '--state', 'join', '--bound', 'clientbound', '--memory'], { stdio: ['pipe', 'pipe', 'pipe'] })
    const out = []
    let err = ''
    child.stdout.on('data', d => out.push(d))
    child.stderr.on('data', d => { err += d })
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', code => {
      const rows = Buffer.concat(out).toString().trim().split('\n').map(l => l.split(' ').map(Number))
      resolve({ code, err: err.slice(0, 500), rows })
    })
    child.stdin.end(stream)
  })
}

run(async () => {
  const { values } = cli(USAGE, {
    xlate: { type: 'string' }, record: { type: 'string' }, clients: { type: 'string', default: '1.8.9,1.12.2,1.16.5,1.20.1,1.21.1,1.21.8' },
    times: { type: 'string', default: '1' }, steps: { type: 'string', default: '6' }, out: { type: 'string' }
  })
  if (!values.xlate || !values.record) throw new Error(USAGE)
  const once = fs.readFileSync(values.record)
  const frames = splitFrames(once)
  const table = loadVersion(779).protocolJson
  const mapped = state => table[state].toClient.types.packet[1][0].type[1].mappings
  const names = { configuration: mapped('configuration'), play: mapped('play') }
  const nameOf = id => names.play['0x' + id.toString(16).padStart(2, '0')] ?? id
  const doing = fs.existsSync(values.record.replace(/bin$/, 'json')) ? JSON.parse(fs.readFileSync(values.record.replace(/bin$/, 'json'))) : []
  const at = n => doing.findLast(([from]) => from <= n)?.[1] ?? ''
  // The play packets again: the whole visit but its configuration, which ends with `finish_configuration`.
  const begins = frames.findIndex(f => f.id === Number(Object.keys(names.configuration).find(k => names.configuration[k] === 'finish_configuration')) && f.payload.length === 1) + 1
  const rest = once.subarray(frames[begins].offset)
  const stream = Buffer.concat([once, ...Array(Number(values.times) - 1).fill(rest)])
  console.log(`${frames.length} packets, ${(once.length / MB).toFixed(1)} MiB, ${doing.length} activities`)
  const all = {}
  await Promise.all(values.clients.split(',').map(async v => {
    const { code, err, rows } = await weigh(path.resolve(values.xlate), toProtocol(v), stream)
    const quarter = q => rows[Math.min(rows.length - 1, Math.floor(rows.length * q / 4))]
    const mb = n => (n / MB).toFixed(1)
    const jumps = rows.map((r, i) => [i ? r[1] - rows[i - 1][1] : 0, i - 1]).filter(([d]) => d > 0).sort((a, b) => b[0] - a[0]).slice(0, Number(values.steps))
    const lines = [`${v}: ${mb(rows[0][0])} MiB before the first packet; in use ${[1, 2, 3, 4].map(q => mb(quarter(q)[0])).join(', ')} at each quarter; taken ${[1, 2, 3, 4].map(q => mb(quarter(q)[1])).join(', ')}${code ? `; ended with ${code} ${err}` : ''}`]
    for (const [d, i] of jumps) {
      const f = frames[i < frames.length ? i : begins + (i - frames.length) % (frames.length - begins)]
      lines.push(`    +${mb(d)} at ${i}: ${i < begins ? 'configuration ' + f.id : nameOf(f.id)} of ${f.payload.length} bytes, ${at(i)}`)
    }
    console.log(lines.join('\n'))
    all[v] = Array.from({ length: 401 }, (_, i) => rows[Math.min(rows.length - 1, Math.floor(rows.length * i / 400))])
  }))
  if (values.out) writeJson(values.out, all)
  return 0
})
