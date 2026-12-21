#!/usr/bin/env node
// Run the packaged plugin directly on Calcite.
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { directClients, directResults, refresh } from '../lib/compatibility.js'
import { runE2E } from '../lib/e2e.js'
import { taskFrom } from '../lib/ports.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { toProtocol, gameVersionOf } from '../lib/versions.js'

const DEFAULT_CLIENTS = directClients().join(',')

const USAGE = `usage: node bin/refract-e2e.js (--task <name> | --slot <n>) [options]

Connects each bot directly to Calcite with Refract installed.

  --translations       check join, blocks, inventory, entities and containers without recording gameplay
  --dig-first          try digging before movement (short run, protocols through 768)
  --no-compression     disable network compression on the test server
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
    translations: { type: 'boolean' },
    'dig-first': { type: 'boolean' },
    'no-compression': { type: 'boolean' },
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
  const installation = process.env.REFRACT_EXPLICIT_GRANT === '1' ? 'explicit-grant' : 'drop-in'
  const summary = { ok: true, plugin, installation, logDir, clients: [] }
  if (values.translations) summary.mode = 'translations'
  if (values.translations && (values.record || values['dig-first'])) throw new Error('--translations cannot be combined with --record or --dig-first')
  if (values['dig-first']) {
    if (values.record) throw new Error('A short interaction test cannot record gameplay results')
    if (values.clients.split(',').some(s => toProtocol(s.trim()) > 768)) {
      throw new Error('Use --clients with protocols through 768 for --dig-first')
    }
  }
  const attempts = new Map()
  for (const client of values.clients.split(',').map(s => s.trim()).filter(Boolean)) {
    const protocol = toProtocol(client)
    const name = gameVersionOf(protocol)
    const attempt = (attempts.get(protocol) ?? 0) + 1
    attempts.set(protocol, attempt)
    log(`${name} (${protocol})`)
    const report = await runE2E({
      client,
      plugin,
      task,
      calcite: values.calcite,
      logDir: path.join(logDir, attempt === 1 ? String(protocol) : `${protocol}-${attempt}`),
      stages: values.translations
        ? ['login', 'spawn', 'chunks', 'blocks', 'inventory', 'entities', 'container', 'leave']
        : values['dig-first'] ? ['login', 'spawn', 'chunks', 'blocks', 'inventory', 'container', 'leave'] : undefined,
      compressionThreshold: values['no-compression'] ? -1 : undefined,
      stageTimeoutMs: Number(values.timeout),
      stayMs: Number(values.stay),
      log: (m) => log(`  ${m}`)
    })
    const failed = report.bot?.stages.find(s => !s.ok)
    summary.clients.push({
      client: name,
      protocol,
      announced: report.bot?.client.announced ?? null,
      ok: report.ok,
      translations: report.translations,
      error: report.error ?? (failed ? `${failed.name}: ${failed.error}` : null),
      stages: report.bot?.stages.map(s => `${s.name}:${s.ok ? 'pass' : 'FAIL'}`) ?? [],
      leftCleanly: report.backend.leftCleanly ?? false,
      logDir: report.logDir
    })
    if (!report.ok) summary.ok = false
    log(`${name}: ${report.ok ? 'PASS' : `FAIL (${summary.clients.at(-1).error})`}`)
  }
  if (values.record) refresh(directResults(summary.clients, installation))
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
