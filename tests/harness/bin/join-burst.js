#!/usr/bin/env node
// Exercise several routes on the same server, defaulting to the four historical timeouts.
// These short sessions never count as full gameplay results.
import fs from 'node:fs'
import path from 'node:path'
import { startCalcite } from '../lib/backend.js'
import { runBot } from '../lib/bot.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { leftCleanly, translationFaults } from '../lib/e2e.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { toProtocol } from '../lib/versions.js'

const stages = ['login', 'spawn', 'chunks', 'stay', 'leave']
const usage = 'usage: node bin/join-burst.js (--slot <n> | --task <name>) [--clients <a,b,...>] [--plugin <file>] [--calcite <exe>] [--log-dir <dir>]'

run(async () => {
  const { values } = cli(usage, {
    task: { type: 'string' }, slot: { type: 'string' }, plugin: { type: 'string' },
    clients: { type: 'string', default: '477,480,575,763' }, calcite: { type: 'string' }, 'log-dir': { type: 'string' }
  })
  if (process.env.REFRACT_EXPLICIT_GRANT === '1') throw new Error('Use the one-file installation for this test')
  const port = portsFor(taskFrom(values)).backend
  const plugin = values.plugin || path.join(repoRoot(), 'build/plugin/refract.calcite')
  const dir = values['log-dir'] || path.join(cacheRoot(), 'join-burst', String(Date.now()))
  const protocols = values.clients.split(',').map(v => toProtocol(v.trim()))
  if (protocols.length < 2 || protocols.length > 10 || new Set(protocols).size !== protocols.length ||
      protocols.some(id => id > 775)) throw new Error('Use 2 to 10 distinct Mineflayer protocols from 1.8 to 26.1')
  let failed = false
  for (let round = 1; round <= 3; round++) {
    const folder = path.join(dir, String(round))
    fs.mkdirSync(folder, { recursive: true })
    const log = path.join(folder, 'backend.log')
    const host = await startCalcite({ port, plugin, calcite: values.calcite, gamemode: 'creative', copyLogTo: log })
    let attempts
    try {
      if (!host.proc.lines.some(line => /Loaded plugin refract /.test(line))) throw new Error('Refract failed to load')
      attempts = await Promise.allSettled(protocols.map(version => runBot({
        port, version, username: 'Join' + version, stages, stayMs: 20000,
        trace: path.join(folder, version + '.trace')
      })))
    } finally {
      await host.stop()
    }
    const text = fs.readFileSync(log, 'utf8')
    const faults = translationFaults(text)
    const results = attempts.map((attempt, index) => {
      const protocol = protocols[index]
      if (attempt.status === 'rejected') return { protocol, ok: false, error: String(attempt.reason) }
      const bot = attempt.value
      const left = leftCleanly(text, bot.username)
      const ok = bot.ok && left && bot.client.announced === protocol &&
        stages.every(name => bot.stages.some(s => s.name === name && s.ok))
      return { protocol, ok, left, bot }
    })
    const ok = !faults.length && results.every(r => r.ok)
    writeJson(path.join(folder, 'report.json'), { ok, faults, results })
    console.log(`Round ${round}: ${ok ? 'PASS' : 'FAIL'} (${folder})`)
    if (!ok) failed = true
    protocols.push(protocols.shift())
  }
  return failed ? 1 : 0
})
