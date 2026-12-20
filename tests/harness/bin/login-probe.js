#!/usr/bin/env node
// The server list ping and the login through the proxy, per client version. See docs/dev/TESTING.md.

import { cli, need, run, writeJson } from '../lib/cli.js'
import { runLoginProbe } from '../lib/login-probe.js'
import { taskFrom } from '../lib/ports.js'

const USAGE = `usage: node bin/login-probe.js --clients <v,v,...> --proxy <path> (--task <name> | --slot <n>) [options]

Starts Calcite 26.4.1 (Velocity forwarding) and the proxy in front of it. For each client
version: a server list ping at that protocol, then a minecraft-protocol client that logs in and
stops once it is in play (before 1.20.2) or configuration. Reports compression, encryption,
success and the states the client went through, stops everything and prints a JSON report.
Exit status 0 only if every ping answered with the client's protocol and every login ended
with success (and, with --online, encrypted).

  --clients <list>   game versions or protocols, comma-separated
  --proxy <path>     the proxy executable
  --online           the proxy in online mode, against a local session server on base + 4
  --signed-key       1.19 to 1.19.2 clients send a chat signing key and sign the verify token
  --calcite <exe>    default $REF/calcite-server/calcite/calcite[.exe]
  --log-dir <dir>    default tests/harness/.cache/login-probe/<task>-<time>
  --out <file>       where the report goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    clients: { type: 'string' },
    proxy: { type: 'string' },
    task: { type: 'string' },
    slot: { type: 'string' },
    online: { type: 'boolean' },
    'signed-key': { type: 'boolean' },
    calcite: { type: 'string' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  need(values, ['clients', 'proxy'], USAGE)
  const report = await runLoginProbe({
    clients: values.clients.split(',').map((s) => s.trim()).filter(Boolean),
    proxy: values.proxy,
    task: taskFrom(values),
    online: Boolean(values.online),
    signedKey: Boolean(values['signed-key']),
    calcite: values.calcite,
    logDir: values['log-dir'],
    log: (m) => process.stderr.write(`[login-probe] ${m}\n`)
  })
  writeJson(values.out, report)
  return report.ok ? 0 : 1
})
