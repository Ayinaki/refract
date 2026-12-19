#!/usr/bin/env node
// Joins a server as a given Minecraft version and runs the scenario. See docs/dev/TESTING.md.

import { cli, need, run, writeJson } from '../lib/cli.js'
import { runBot, STAGES } from '../lib/bot.js'

const USAGE = `usage: node bin/bot.js --port <p> --version <protocol|game version> [options]

Joins with mineflayer (offline) and runs, each with a timeout: ${STAGES.join(', ')}.
Prints a JSON report. Exit status 0 if every stage passed and no packet failed to parse, else 1.
The blocks and inventory stages expect creative mode.

  --host <h>          default 127.0.0.1
  --username <name>   default RefractBot
  --timeout <ms>      per stage, default 20000
  --stages <a,b,...>  run only these stages (default all)
  --out <file>        where the report goes (default standard output)
  --quiet             no progress lines on standard error`

run(async () => {
  const { values } = cli(USAGE, {
    host: { type: 'string', default: '127.0.0.1' },
    port: { type: 'string' },
    version: { type: 'string' },
    username: { type: 'string', default: 'RefractBot' },
    timeout: { type: 'string', default: '20000' },
    stages: { type: 'string' },
    out: { type: 'string' },
    quiet: { type: 'boolean' }
  })
  need(values, ['port', 'version'], USAGE)
  const report = await runBot({
    host: values.host,
    port: Number(values.port),
    version: values.version,
    username: values.username,
    timeoutMs: Number(values.timeout),
    stages: values.stages ? values.stages.split(',') : STAGES,
    log: values.quiet ? () => {} : (m) => process.stderr.write(`[bot] ${m}\n`)
  })
  writeJson(values.out, report)
  return report.ok ? 0 : 1
})
