#!/usr/bin/env node
// Run the packaged plugin directly on Calcite.
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { directResults, refresh } from '../lib/compatibility.js'
import { runE2E } from '../lib/e2e.js'
import { taskFrom } from '../lib/ports.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { toProtocol, gameVersionOf } from '../lib/versions.js'

const DEFAULT_CLIENTS = '26.1,1.21.11,1.21.10,1.21.8,1.21.6,1.21.5,1.21.4,1.21.3,1.21.1,1.20.6,1.20.4,1.20.2,1.20.1,1.19.4,1.19.3,1.19.2,1.19,1.18.2,1.18.1,1.17.1,1.17,1.16.5,1.16.3,1.16.2,1.16.1,1.16,1.15.2,1.15.1,1.15'

const USAGE = `usage: node bin/refract-e2e.js (--task <name> | --slot <n>) [options]

Connects each bot directly to Calcite with Refract installed.

  --record             update the compatibility chart with these results
  --clients <a,b,...>  client versions, default ${DEFAULT_CLIENTS}
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --stay <ms>          how long the bot idles in its stay stage, default 20000
  --timeout <ms>       per bot stage, default 20000
  --log-dir <dir>      default tests/harness/.cache/refract-e2e/<time>, one folder per client
  --out <file>         where the summary goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    record: { type: 'boolean' },
    clients: { type: 'string', default: DEFAULT_CLIENTS },
    plugin: { type: 'string' },
    calcite: { type: 'string' },
    stay: { type: 'string', default: '20000' },
    timeout: { type: 'string', default: '20000' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  const log = (m) => process.stderr.write(`[refract-e2e] ${m}\n`)
  const task = taskFrom(values)
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'refract-e2e', String(Date.now()))
  const plugin = values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite')
  if (!fs.existsSync(plugin)) throw new Error('Run bash plugin/build.sh first or supply --plugin')
  const summary = { ok: true, plugin, logDir, clients: [] }
  for (const client of values.clients.split(',').map(s => s.trim()).filter(Boolean)) {
    const protocol = toProtocol(client)
    const name = gameVersionOf(protocol)
    log(`${name} (${protocol})`)
    const report = await runE2E({
      client,
      plugin,
      task,
      calcite: values.calcite,
      logDir: path.join(logDir, String(protocol)),
      stageTimeoutMs: Number(values.timeout),
      stayMs: Number(values.stay),
      log: (m) => log(`  ${m}`)
    })
    const failed = report.bot?.stages.find(s => !s.ok)
    summary.clients.push({
      client: name,
      protocol,
      ok: report.ok,
      error: report.error ?? (failed ? `${failed.name}: ${failed.error}` : null),
      stages: report.bot?.stages.map(s => `${s.name}:${s.ok ? 'pass' : 'FAIL'}`) ?? [],
      leftCleanly: report.backend.leftCleanly ?? false,
      logDir: report.logDir
    })
    if (!report.ok) summary.ok = false
    log(`${name}: ${report.ok ? 'PASS' : `FAIL (${summary.clients.at(-1).error})`}`)
  }
  if (values.record) refresh(directResults(summary.clients))
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
