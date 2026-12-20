#!/usr/bin/env node
// Backend, proxy, bot, teardown, in one command. See docs/dev/TESTING.md.

import { cli, need, run, writeJson } from '../lib/cli.js'
import { runE2E } from '../lib/e2e.js'
import { taskFrom } from '../lib/ports.js'

const USAGE = `usage: node bin/e2e.js --client <version> --proxy <path> (--task <name> | --slot <n>) [options]

Starts Calcite 26.4.1 (creative, Velocity forwarding with a fresh secret), starts the proxy in
front of it with the command line in docs/dev/TESTING.md, runs the bot through the proxy as
--client, stops everything and prints a JSON report. Exit status 0 only if every bot stage
passed, no packet failed to parse and the proxy stayed up.

  --proxy <path>           the proxy executable; a .js file runs with this Node
  --backend calcite|squid  default calcite; squid is flying-squid, for testing the harness
  --backend-version <v>    the game version flying-squid speaks
  --calcite <exe>          default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>          default tests/harness/.cache/e2e/<task>-<time>
  --timeout <ms>           per bot stage, default 20000
  --stay <ms>              how long the bot's stay stage idles, default 20000
  --no-tap                 don't check the packets between the proxy and Calcite
  --out <file>             where the report goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    client: { type: 'string' },
    proxy: { type: 'string' },
    task: { type: 'string' },
    slot: { type: 'string' },
    backend: { type: 'string', default: 'calcite' },
    'backend-version': { type: 'string' },
    calcite: { type: 'string' },
    'log-dir': { type: 'string' },
    timeout: { type: 'string', default: '20000' },
    stay: { type: 'string', default: '20000' },
    'no-tap': { type: 'boolean' },
    out: { type: 'string' }
  })
  need(values, ['client', 'proxy'], USAGE)
  const report = await runE2E({
    client: values.client,
    proxy: values.proxy,
    task: taskFrom(values),
    backend: values.backend,
    backendVersion: values['backend-version'],
    calcite: values.calcite,
    logDir: values['log-dir'],
    stageTimeoutMs: Number(values.timeout),
    stayMs: Number(values.stay),
    tap: values['no-tap'] ? false : undefined,
    log: (m) => process.stderr.write(`[e2e] ${m}\n`)
  })
  writeJson(values.out, report)
  if (!report.ok) process.stderr.write(`[e2e] FAIL: ${report.error ?? 'a bot stage failed'}; logs in ${report.logDir}\n`)
  return report.ok ? 0 : 1
})
