#!/usr/bin/env node
// The newer-textures prototype through the packaged plugin. See docs/dev/LEGACY_TEXTURES.md.
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { slotFor, taskFrom } from '../lib/ports.js'
import { runFetching } from '../lib/texture-fetch.js'
import { runTextures } from '../lib/textures.js'
import { toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/textures.js (--task <name> | --slot <n>) [options]

Lets the plugin fetch its textures from Mojang on a new server, and from servers that get it wrong.
Then joins with bots that accept, decline, lose or ignore the pack, and checks which blocks and items
reach each and what the server keeps. One server runs at a time.

  --clients <a,b>    default 1.8.9,1.14.4,1.16.5,1.20.1,1.21.1,1.21.4,1.21.11, or "none"
  --fetch <a,b>      only these fetches, or "none" (default all)
  --plugin <path>    default build/plugin/refract.calcite
  --calcite <exe>    default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>    default tests/harness/.cache/textures/<time>
  --out <file>       where the report goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: '1.8.9,1.14.4,1.16.5,1.20.1,1.21.1,1.21.4,1.21.11' },
    fetch: { type: 'string' },
    plugin: { type: 'string' },
    calcite: { type: 'string' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[textures] ${m}\n`)
  const plugin = path.resolve(values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite'))
  if (!fs.existsSync(plugin)) throw new Error('Run bash plugin/build.sh first or supply --plugin')
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'textures', String(Date.now()))
  const slot = slotFor(taskFrom(values))
  const only = values.fetch?.split(',')
  const fetching = values.fetch === 'none' ? { ok: true, cases: [] } : await runFetching({ task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, 'fetch'), log, only })
  const clients = []
  for (const client of values.clients.split(',').filter(c => c !== 'none')) {
    const protocol = toProtocol(client.trim())
    try {
      clients.push(await runTextures({ protocol, task: slot, plugin, calcite: values.calcite, logDir: path.join(logDir, String(protocol)), log }))
    } catch (e) {
      clients.push({ protocol, ok: false, error: e.stack, runs: [] })
    }
  }
  for (const c of clients) {
    log(`${c.protocol}: ${c.ok ? 'PASS' : 'FAIL'}${c.error ? ` ${c.error}` : ''}`)
    for (const r of c.runs) log(`  ${r.answer}: ${r.problems.length ? r.problems.slice(0, 6).join(' | ') : 'ok'} ${JSON.stringify(r.times)}`)
  }
  const summary = { ok: fetching.ok && clients.every(c => c.ok), logDir, fetching, clients }
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
