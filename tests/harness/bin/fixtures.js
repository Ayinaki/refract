#!/usr/bin/env node
// Writes packet streams for translators to read. See docs/dev/TESTING.md.

import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { buildFixture, genPath, RECORDED_VERSIONS, ensureRecorded, MINECRAFT_PACKETS } from '../lib/fixtures.js'
import { coverage, loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'
import { normBound, normState } from '../lib/protocol.js'

const USAGE = `usage: node bin/fixtures.js --version <v> --state <state> --bound <bound> [options]
       node bin/fixtures.js --all [--source <s>] [--seed <n>]
       node bin/fixtures.js --list

Builds a stream of framed packets (VarInt length, VarInt ID, body) for one version, state and
bound, and a manifest beside it saying where each packet came from.

  --source auto|real|capture|recorded|synth   default auto: real packets first, then one
                       synthesized packet for each packet type they lack
  --seed <n>           seed for synthesized packets (default 1); same seed, same bytes
  --per-packet <n>     synthesized packets per type (default 1)
  --max-real <n>       at most n real packets per type (default: all)
  --out <file>         default tests/fixtures/<protocol>/gen/<state>-<bound>.<source>.bin
  --all                every version, state and bound that has data
  --list               which versions have schema data, recordings and captures
  --fetch              download ${MINECRAFT_PACKETS} into the cache and stop`

const STATES = ['handshaking', 'status', 'login', 'configuration', 'play']
const DIRS = ['toClient', 'toServer']

run(async () => {
  const { values } = cli(USAGE, {
    version: { type: 'string' },
    state: { type: 'string' },
    bound: { type: 'string' },
    source: { type: 'string', default: 'auto' },
    seed: { type: 'string', default: '1' },
    'per-packet': { type: 'string', default: '1' },
    'max-real': { type: 'string', default: '0' },
    out: { type: 'string' },
    all: { type: 'boolean' },
    list: { type: 'boolean' },
    fetch: { type: 'boolean' }
  })
  if (values.fetch) {
    process.stdout.write(`${ensureRecorded()}\n`)
    return 0
  }
  if (values.list) {
    const recorded = new Set(RECORDED_VERSIONS.map(toProtocol))
    const rows = coverage().map(c => ({
      ...c,
      recorded: recorded.has(c.protocol) ? 'play clientbound' : null,
      capture: fs.existsSync(path.join(path.dirname(genPath(c.protocol, 'x', 'x', 'x')), '..', 'capture')) ? 'yes' : null
    }))
    writeJson('-', rows)
    return 0
  }
  const opts = {
    source: values.source,
    seed: values.seed,
    perPacket: Number(values['per-packet']),
    maxReal: Number(values['max-real'])
  }
  const jobs = []
  if (values.all) {
    for (const p of PROTOCOLS) {
      let v
      try { v = loadVersion(p) } catch { continue }
      for (const st of STATES) for (const d of DIRS) if (v.protocolJson[st]?.[d]) jobs.push({ version: p, state: st, bound: d })
    }
  } else {
    for (const n of ['version', 'state', 'bound']) {
      if (!values[n]) { process.stderr.write(`missing --${n}\n\n${USAGE}\n`); return 2 }
    }
    jobs.push({ version: values.version, state: normState(values.state), bound: normBound(values.bound) })
  }
  let bad = 0
  for (const j of jobs) {
    const { stream, manifest } = buildFixture({ ...j, ...opts })
    const out = (!values.all && values.out) || genPath(manifest.version.protocol, manifest.state, manifest.bound, opts.source)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, stream)
    writeJson(out.replace(/\.bin$/, '') + '.json', manifest)
    const sources = {}
    for (const p of manifest.packets) sources[p.source] = (sources[p.source] ?? 0) + 1
    process.stderr.write(`${out}: ${manifest.packets.length} packets ${JSON.stringify(sources)}` +
      (manifest.rejected.length ? `, ${manifest.rejected.length} real packets rejected` : '') +
      (manifest.synthFailures.length ? `, ${manifest.synthFailures.length} types not synthesized` : '') + '\n')
    if (manifest.rejected.length || manifest.synthFailures.length) bad++
  }
  return bad ? 1 : 0
})
