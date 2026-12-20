#!/usr/bin/env node
// The repeatable end-to-end run: builds Refract's proxy, then for each client version starts
// Calcite, the proxy and the checking tap, plays the bot's whole session through them and stops
// everything. See docs/dev/TESTING.md, "refract-e2e".

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { cli, run, writeJson } from '../lib/cli.js'
import { runE2E } from '../lib/e2e.js'
import { taskFrom } from '../lib/ports.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { toProtocol, gameVersionOf } from '../lib/versions.js'

const DEFAULT_CLIENTS = '26.1,1.21.11,1.21.10,1.21.8,1.21.6,1.21.5,1.21.4,1.21.3,1.21.1,1.20.6,1.20.4,1.20.2,1.20.1,1.19.4,1.19.3,1.19.2,1.19,1.18.2,1.18.1,1.17.1,1.17,1.16.5,1.16.3,1.16.2,1.16.1,1.16,1.15.2'

const USAGE = `usage: node bin/refract-e2e.js (--task <name> | --slot <n>) [options]

Builds the proxy (calx build --release proxy/refract_proxy.calx), then for each client version,
one after another: starts Calcite 26.4.1, the proxy in front of it and the tap that checks every
packet between them, runs the bot's whole session through the proxy (login, spawn, chunks, move,
chat, blocks, inventory, entities, container, weather, sign, tablist, damage, death, dimension,
explore, stay, leave), and stops everything. Prints a JSON summary. Exit status 0
only if every client passed.

  --clients <a,b,...>  client versions, default ${DEFAULT_CLIENTS}
  --proxy <path>       use this proxy executable and don't build one
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --stay <ms>          how long the bot idles in its stay stage, default 20000
  --timeout <ms>       per bot stage, default 20000
  --log-dir <dir>      default tests/harness/.cache/refract-e2e/<time>, one folder per client
  --out <file>         where the summary goes (default standard output)`

function buildProxy (out, log) {
  const root = repoRoot()
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const args = ['build', '--release', 'proxy/refract_proxy.calx', '-o', out]
  log(`building the proxy: calx ${args.join(' ')}`)
  const r = spawnSync('calx', args, { cwd: root, encoding: 'utf8', windowsHide: true })
  if (r.error) throw new Error(`calx could not be run: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`calx build failed (exit ${r.status}):\n${r.stdout}${r.stderr}`)
}

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: DEFAULT_CLIENTS },
    proxy: { type: 'string' },
    calcite: { type: 'string' },
    stay: { type: 'string', default: '20000' },
    timeout: { type: 'string', default: '20000' },
    'log-dir': { type: 'string' },
    out: { type: 'string' }
  })
  const log = (m) => process.stderr.write(`[refract-e2e] ${m}\n`)
  const task = taskFrom(values)
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'refract-e2e', String(Date.now()))
  let proxy = values.proxy
  if (!proxy) {
    proxy = path.join(repoRoot(), 'build', process.platform === 'win32' ? 'refract-proxy.exe' : 'refract-proxy')
    buildProxy(proxy, log)
  }
  const summary = { ok: true, proxy, logDir, clients: [] }
  for (const client of values.clients.split(',').map(s => s.trim()).filter(Boolean)) {
    const protocol = toProtocol(client)
    const name = gameVersionOf(protocol)
    log(`${name} (${protocol})`)
    const report = await runE2E({
      client,
      proxy,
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
      backendPackets: report.tap ? { serverbound: report.tap.serverbound.total, clientbound: report.tap.clientbound.total, failed: report.tap.serverbound.failed + report.tap.clientbound.failed } : null,
      logDir: report.logDir
    })
    if (!report.ok) summary.ok = false
    log(`${name}: ${report.ok ? 'PASS' : `FAIL (${summary.clients.at(-1).error})`}`)
  }
  writeJson(values.out, summary)
  return summary.ok ? 0 : 1
})
