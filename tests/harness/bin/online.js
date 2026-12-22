#!/usr/bin/env node
// Online login with every version, as a program the workflows can run: "Online login" in docs/dev/TESTING.md.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pluginProfile } from '../lib/backend.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { repoRoot } from '../lib/paths.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

const USAGE = `usage: node bin/online.js [options]

Joins a server in online mode with every version from 1.8 to 26.3, once with a session that isn't valid and once with one that
is, against a stand-in for Mojang's session service (upstream/check-online.mjs --legacy-online). No account is needed.

  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REFRACT_CALCITE
  --clients <a,b,...>  client versions, default all of them
  --task <name>        name for the ports (default online)
  --log-dir <dir>      what the check said (default build/online)
  --out <file>         where the summary goes (default standard output)`

run(async () => {
  const { values } = cli(USAGE, {
    plugin: { type: 'string', default: path.join(repoRoot(), 'build', 'plugin', 'refract.calcite') },
    calcite: { type: 'string', default: process.env.REFRACT_CALCITE ?? '' },
    clients: { type: 'string' },
    task: { type: 'string', default: 'online' },
    'log-dir': { type: 'string', default: path.join(repoRoot(), 'build', 'online') },
    out: { type: 'string' }
  })
  // 26.4 and 26.4.1 speak the server's own login, which that program only checks with Calcite's sources at hand.
  const protocols = values.clients ? values.clients.split(',').map(v => toProtocol(v.trim())) : PROTOCOLS.filter(p => p < 778)
  const began = Date.now()
  const { said, status } = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot(), 'upstream', 'check-online.mjs'), '--legacy-online', '--legacy-clients', protocols.join(','),
      '--calcite', values.calcite, '--bundle', path.resolve(values.plugin), '--task', values.task], { stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { said += bytes })
    child.on('error', reject)
    child.on('close', status => resolve({ said, status }))
  })
  fs.mkdirSync(values['log-dir'], { recursive: true })
  fs.writeFileSync(path.join(values['log-dir'], 'online.txt'), said)
  const lines = said.split('\n')
  const failed = lines.filter(l => /^FAIL /.test(l))
  const passed = lines.filter(l => /^pass /.test(l)).length
  // It ended early, and has said less than it should.
  if (status !== 0 && !failed.length) failed.push(`FAIL  it ended with status ${status}: ${lines.filter(Boolean).slice(-3).join(' | ')}`)
  // Two for the session that isn't valid and four for the other.
  if (!failed.length && passed < protocols.length * 6) failed.push(`FAIL  only ${passed} checks for ${protocols.length} versions`)
  const profile = lines.map(pluginProfile).find(Boolean) ?? null
  for (const line of failed) process.stderr.write(`${line}\n`)
  process.stderr.write(`online login: ${passed} of ${passed + failed.length} checks passed with ${protocols.length} versions, after ${Math.round((Date.now() - began) / 1000)} s` +
    `${profile ? `, ${profile.calls} calls of Refract, the slowest ${profile.slowestMs} ms` : ''}\n`)
  writeJson(values.out, { ok: !failed.length, passed, failed, profile, protocols })
  return failed.length ? 1 : 0
})
