#!/usr/bin/env node
// Online login with every version, in parts that run at the same time: "Online login" in docs/dev/TESTING.md.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { cli, run, writeJson } from '../lib/cli.js'
import { repoRoot } from '../lib/paths.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/online.js [options]

Joins a server in online mode with every version from 1.8 to 26.3, once with a session that isn't valid and once with one that
is, against a stand-in for Mojang's session service (upstream/check-online.mjs --legacy-online). No account is needed.

  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REFRACT_CALCITE
  --clients <a,b,...>  client versions, default all of them
  --at-once <n>        how many servers run at the same time, with a part of the versions each (default 4)
  --task <name>        name for the ports (default online)
  --log-dir <dir>      what each part said (default build/online)
  --out <file>         where the summary goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    plugin: { type: 'string', default: path.join(repoRoot(), 'build', 'plugin', 'refract.calcite') },
    calcite: { type: 'string', default: process.env.REFRACT_CALCITE ?? '' },
    clients: { type: 'string' },
    'at-once': { type: 'string', default: '4' },
    task: { type: 'string', default: 'online' },
    'log-dir': { type: 'string', default: path.join(repoRoot(), 'build', 'online') },
    out: { type: 'string' }
  })
  // 26.4 and 26.4.1 speak the server's own login, which that program only checks with Calcite's sources at hand.
  const protocols = values.clients ? values.clients.split(',').map(v => toProtocol(v.trim())) : PROTOCOLS.filter(p => p < 778)
  const parts = Array.from({ length: Math.min(Number(values['at-once']), protocols.length) }, () => [])
  protocols.forEach((p, i) => parts[i % parts.length].push(p))
  fs.mkdirSync(values['log-dir'], { recursive: true })
  const began = Date.now()
  const reports = await Promise.all(parts.map((part, i) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot(), 'upstream', 'check-online.mjs'), '--legacy-online', '--legacy-clients', part.join(','),
      '--calcite', values.calcite, '--bundle', path.resolve(values.plugin), '--task', `${values.task}-${i}`], { stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { said += bytes })
    child.on('error', reject)
    child.on('close', status => {
      fs.writeFileSync(path.join(values['log-dir'], `part-${i + 1}.txt`), said)
      const lines = said.split('\n')
      const failed = lines.filter(l => /^FAIL /.test(l))
      // A part that ends early has said less than it should, and nothing of it may count as passed.
      if (status !== 0 && !failed.length) failed.push(`FAIL  part ${i + 1} ended with status ${status}: ${lines.filter(Boolean).slice(-3).join(' | ')}`)
      resolve({ protocols: part, passed: lines.filter(l => /^pass /.test(l)).length, failed, seconds: Math.round((Date.now() - began) / 1000) })
    })
  })))
  const failed = reports.flatMap(r => r.failed)
  const passed = reports.reduce((n, r) => n + r.passed, 0)
  for (const line of failed) process.stderr.write(`${line}\n`)
  process.stderr.write(`online login: ${passed} of ${passed + failed.length} checks passed with ${protocols.length} versions, after ${Math.max(...reports.map(r => r.seconds))} s\n`)
  writeJson(values.out, { ok: !failed.length, passed, failed, parts: reports })
  return failed.length ? 1 : 0
})
