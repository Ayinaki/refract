#!/usr/bin/env node
// Proves the harness works without Refract. See docs/dev/TESTING.md, "Proving the harness".

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { buildFixture, RECORDED_VERSIONS } from '../lib/fixtures.js'
import { validateStream } from '../lib/validate.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { startCalcite, defaultCalcite, removeDir } from '../lib/backend.js'
import { ensureSessionBot, parseSessionRecord, runSessionBot } from '../lib/capture.js'
import { runBot } from '../lib/bot.js'
import { runE2E } from '../lib/e2e.js'
import { harnessRoot } from '../lib/paths.js'
import { startProcess, waitForLine, onCleanup } from '../lib/proc.js'

const USAGE = `usage: node bin/selftest.js (--task <name> | --slot <n>) [--only a,b] [--out <file>]

Runs, in order: recorded fixtures validate; synthesized fixtures are reproducible; Calcite starts
with Velocity forwarding, holds a direct 26.4.1 client at
the forwarding query and is cleaned up; the bot passes its
scenario against flying-squid (--squid-version, default 1.18.2); e2e passes through the
passthrough proxy to flying-squid; e2e reports a failure (client 26.1 through the passthrough
proxy to Calcite) and still tears down. Steps that need $REF are skipped without it.
Exit status 0 only if no step failed.`

const SQUID_VERSION = '1.18.2'

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    only: { type: 'string' },
    out: { type: 'string' },
    'squid-version': { type: 'string', default: SQUID_VERSION }
  })
  const task = taskFrom(values) ?? 'harness-selftest'
  const ports = portsFor(task)
  const squidVersion = values['squid-version']
  const only = values.only ? values.only.split(',') : null
  const results = []
  const log = (m) => process.stderr.write(`[selftest] ${m}\n`)
  const step = async (name, fn) => {
    if (only && !only.includes(name)) return
    const t0 = Date.now()
    let r
    try {
      r = await fn()
    } catch (e) {
      r = { ok: false, error: e.message }
    }
    r.ms = Date.now() - t0
    results.push({ name, ...r })
    log(`${name}: ${r.skipped ? 'skipped' : r.ok ? 'pass' : 'FAIL'}${r.error ? ` (${r.error})` : ''}${r.skipped ? ` (${r.skipped})` : ''}`)
  }

  await step('recorded-fixtures', async () => {
    const versions = []
    for (const gv of RECORDED_VERSIONS) {
      const { stream, manifest } = buildFixture({ version: gv, state: 'play', bound: 'clientbound', source: 'recorded' })
      const v = validateStream(stream, { version: gv, state: 'play', bound: 'clientbound' })
      versions.push({ version: gv, packets: v.total, failed: v.failed, rejected: manifest.rejected.length })
    }
    return { ok: versions.every(v => v.failed === 0 && v.rejected === 0 && v.packets > 0), versions }
  })

  await step('synth-reproducible', async () => {
    const a = buildFixture({ version: 769, state: 'play', bound: 'clientbound', source: 'synth', seed: 42 })
    const b = buildFixture({ version: 769, state: 'play', bound: 'clientbound', source: 'synth', seed: 42 })
    const c = buildFixture({ version: 769, state: 'play', bound: 'clientbound', source: 'synth', seed: 43 })
    return { ok: a.stream.equals(b.stream) && !a.stream.equals(c.stream) && a.manifest.synthFailures.length === 0, packets: a.manifest.packets.length }
  })

  await step('calcite-backend', async () => {
    const exe = defaultCalcite()
    if (!exe || !fs.existsSync(exe)) return { ok: true, skipped: 'no Calcite: set REF or REFRACT_CALCITE' }
    const backend = await startCalcite({ port: ports.backend, forwardingSecret: true })
    const dir = backend.dir
    const pid = backend.proc.child.pid
    let refused = null
    try {
      let bot = null
      try { bot = ensureSessionBot({ log }) } catch (e) { refused = `not checked: ${e.message}` }
      if (bot) {
        const work = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-selftest-'))
        const rec = path.join(work, 'record.bin')
        // With forwarding on, Calcite answers a client's hello with a login query on
        // velocity:player_info (login packet 4, custom_query) and waits for the proxy's signed
        // answer; the bot has none, so it gets no further and gives up after its 20 s step limit.
        await runSessionBot({ exe: bot, port: ports.backend, recordFile: rec, timeoutMs: 45000 })
        const entries = fs.existsSync(rec) ? parseSessionRecord(fs.readFileSync(rec)) : []
        const query = entries.find(e => e.state === 'login' && e.payload[0] === 4)
        const finished = entries.some(e => e.state === 'login' && e.payload[0] === 2)
        refused = query && !finished ? query.payload.subarray(1).toString('latin1').replace(/[^\x20-\x7e]/g, '') : null
        await removeDir(work)
      }
    } finally {
      await backend.stop()
    }
    const cleaned = !fs.existsSync(dir)
    let running = false
    try { process.kill(pid, 0); running = true } catch {}
    const refusedOk = refused === null ? false : (refused.startsWith('not checked') || refused.includes('velocity:player_info'))
    return { ok: cleaned && !running && refusedOk, folderRemoved: cleaned, processGone: !running, directClientAskedFor: refused }
  })

  await step('bot-vs-squid', async () => {
    const proc = startProcess(process.execPath, [path.join(harnessRoot(), 'bin', 'squid.js'), '--port', String(ports.backend), '--version', squidVersion], { label: 'flying-squid' })
    const unregister = onCleanup(() => proc.stop(3000))
    try {
      await waitForLine(proc, /^ready/, 60000, 'flying-squid ready')
      // A short stay: flying-squid's keep-alives are not vanilla's 15 s.
      const report = await runBot({ port: ports.backend, version: squidVersion, stayMs: 3000, log: (m) => log(`[bot] ${m}`) })
      return { ok: report.ok, stages: report.stages.map(s => `${s.name}:${s.ok ? 'pass' : s.error}`), parseErrors: report.parseErrors }
    } finally {
      await proc.stop(3000, (c) => c.stdin.end())
      unregister()
    }
  })

  await step('e2e-passthrough', async () => {
    const r = await runE2E({ client: squidVersion, proxy: path.join(harnessRoot(), 'bin', 'passthrough-proxy.js'), task, backend: 'squid', backendVersion: squidVersion, stayMs: 3000, log })
    return { ok: r.ok, error: r.error, logDir: r.logDir, stages: r.bot?.stages.map(s => `${s.name}:${s.ok ? 'pass' : s.error}`) }
  })

  await step('e2e-reports-failure', async () => {
    const exe = defaultCalcite()
    if (!exe || !fs.existsSync(exe)) return { ok: true, skipped: 'no Calcite: set REF or REFRACT_CALCITE' }
    const r = await runE2E({ client: '26.1', proxy: path.join(harnessRoot(), 'bin', 'passthrough-proxy.js'), task, backend: 'calcite', stageTimeoutMs: 10000, log })
    const failedStage = r.bot?.stages.find(s => !s.ok)
    return { ok: r.ok === false, expected: 'a 26.1 client through a passthrough proxy cannot join Calcite 26.4.1', failedAt: failedStage?.name ?? null, why: failedStage?.error ?? r.error }
  })

  const failed = results.filter(r => !r.ok)
  writeJson(values.out, { ok: failed.length === 0, results })
  return failed.length ? 1 : 0
})
