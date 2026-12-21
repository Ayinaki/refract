#!/usr/bin/env node
// Ramp up mixed-version players on one disposable server. A successful test
// requires all of them to see one another and hear the same player message.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startCalcite } from '../lib/backend.js'
import { runBot } from '../lib/bot.js'
import { cli, run, writeJson } from '../lib/cli.js'
import { leftCleanly, translationFaults } from '../lib/e2e.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { toProtocol, PROTOCOLS } from '../lib/versions.js'

const stages = ['login', 'spawn', 'chunks', 'multiplayer', 'stay', 'leave']
const usage = 'usage: node bin/multiplayer.js --slot <n> [--players 10] [--clients <a,b,...>] [--plugin <file>] [--calcite <exe>] [--log-dir <dir>]'

run(async () => {
  const { values } = cli(usage, {
    task: { type: 'string' }, slot: { type: 'string' }, plugin: { type: 'string' },
    clients: { type: 'string', default: '47,110,315,340,393,498,754,759,770,775' },
    players: { type: 'string', default: '10' }, calcite: { type: 'string' }, 'log-dir': { type: 'string' }
  })
  if (process.env.REFRACT_EXPLICIT_GRANT === '1') throw new Error('Use the one-file installation')
  const count = Number(values.players)
  const protocols = values.clients.split(',').map(s => toProtocol(s.trim()))
  if (!Number.isInteger(count) || count < 2 || count > 200) throw new Error('Use 2 to 200 players')
  if (protocols.length > count || new Set(protocols).size !== protocols.length || protocols.length < 2 ||
      protocols.some(p => !PROTOCOLS.includes(p) || p > 775)) throw new Error('Use distinct Mineflayer protocols from 1.8 to 26.1, one player or more per protocol')
  const port = portsFor(taskFrom(values)).backend
  const plugin = values.plugin || path.join(repoRoot(), 'build/plugin/refract.calcite')
  const dir = values['log-dir'] || path.join(cacheRoot(), 'multiplayer', String(Date.now()))
  fs.mkdirSync(dir, { recursive: true })
  const log = path.join(dir, 'backend.log')
  const host = await startCalcite({
    port, plugin, calcite: values.calcite, gamemode: 'creative', copyLogTo: log,
    properties: { 'max-players': count }
  })
  const users = Array.from({ length: count }, (_, i) => ({
    username: 'Probe' + i, version: protocols[i % protocols.length]
  }))
  const group = new Map()
  const marker = 'mixed' + Date.now()
  const heard = new Set()
  const jobs = []
  let failure
  let sent = false
  let complete = false
  const timeoutMs = 30000 + count * 1000
  async function inspectPlayers (bot) {
    const message = text => { if (text.includes(marker)) heard.add(bot.username) }
    bot.on('messagestr', message)
    group.set(bot.username, bot)
    try {
      while (!complete && !failure) {
        if (group.size === count && !sent && bot.username === users[0].username && [...group.values()].every(b => users.every(u => b.players[u.username]))) {
          sent = true
          bot.chat(marker)
        }
        if (heard.size === count) complete = true
        else await sleep(100)
      }
      if (!complete) throw new Error('Group did not finish')
      return { players: count, receivedChat: true }
    } finally {
      bot.off('messagestr', message)
    }
  }
  let attempts
  try {
    if (!host.proc.lines.some(line => /Loaded plugin refract /.test(line))) throw new Error('Refract failed to load')
    for (const user of users) {
      if (failure) break
      if (os.freemem() < 2 * 1024 ** 3) {
        failure = 'Low free memory on the test machine'
        break
      }
      jobs.push(runBot({ ...user, port, stages, inspectPlayers, timeoutMs }).then(bot => {
        if (!bot.ok) failure ||= bot.username + ': ' + (bot.stages.find(s => !s.ok)?.error || 'client error')
        return bot
      }, err => {
        failure ||= String(err)
        return { username: user.username, ok: false, error: String(err) }
      }))
      await sleep(250)
    }
  } finally {
    attempts = await Promise.all(jobs)
    await host.stop()
  }
  const text = fs.readFileSync(log, 'utf8')
  const faults = translationFaults(text)
  const results = attempts.map((bot, i) => {
    const left = leftCleanly(text, bot.username)
    const ok = bot.ok && left && bot.client.announced === users[i].version &&
      stages.every(name => bot.stages.some(s => s.name === name && s.ok))
    return { ok, left, bot }
  })
  const ok = complete && !failure && !faults.length && results.length === count && results.every(r => r.ok)
  writeJson(path.join(dir, 'report.json'), { ok, count, ready: group.size, heard: heard.size, failure, faults, results })
  console.log(count, ok ? 'PASS' : 'FAIL', 'ready', group.size, 'heard', heard.size, failure || '', dir)
  return ok ? 0 : 1
})
