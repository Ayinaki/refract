// Checks debug mode end to end: for each client, starts a throwaway Calcite with the packed
// plugin and a plugins/refract/config.toml, joins a bot that digs, places, moves items, sees
// entities and opens a chest, and then reads the server log.
//
//   node plugin/debug-check.mjs --task <name> [--clients 1.8.9,26.1] [--mode on|trace|off|all]
//       [--bundle build/plugin/refract.calcite] [--stay <ms>] [--out <file>] [--keep-logs <dir>]
//
// `on` sets `debug = true`, `trace` also `trace = true` for the bot, `off` writes no config at
// all (the defaults). `all` runs the three in turn. A run passes when the bot's stages pass, the
// plugin had no time-budget fault, and the log has the debug output the mode asks for and none
// that it doesn't. Run `npm ci` in tests/harness first and set REF (AGENT_GUIDE.md). Every server
// it starts is stopped before it exits. Exits 0 only if every run passed.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startCalcite } from '../tests/harness/lib/backend.js'
import { runBot } from '../tests/harness/lib/bot.js'
import { consoleLiftFor } from '../tests/harness/lib/e2e.js'
import { portsFor } from '../tests/harness/lib/ports.js'
import { gameVersionOf, toProtocol } from '../tests/harness/lib/versions.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const task = option('--task', process.env.REFRACT_TASK)
if (!task) throw new Error('pass --task <name> (it picks the ports, see docs/dev/TESTING.md)')
const bundle = path.resolve(option('--bundle', path.join(here, '..', 'build', 'plugin', 'refract.calcite')))
if (!fs.existsSync(bundle)) throw new Error(`no plugin at ${bundle}: run bash plugin/build.sh`)
const newest = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((t, e) => {
  const p = path.join(dir, e.name)
  if (e.isDirectory()) return e.name === '.calx' ? t : Math.max(t, newest(p))
  return e.name.endsWith('.calx') ? Math.max(t, fs.statSync(p).mtimeMs) : t
}, 0)
const source = Math.max(newest(path.join(here, '..', 'engine')), newest(here))
if (!args.includes('--bundle') && source > fs.statSync(bundle).mtimeMs) {
  throw new Error(`${bundle} is older than the sources: run bash plugin/build.sh`)
}
const clients = option('--clients', '1.8.9,26.1').split(',').map(s => s.trim()).filter(Boolean)
const mode = option('--mode', 'all')
const modes = mode === 'all' ? ['off', 'on', 'trace'] : [mode]
const stayMs = Number(option('--stay', '3000'))
const keep = option('--keep-logs', null)
const port = portsFor(task).backend
const STAGES = ['login', 'spawn', 'chunks', 'blocks', 'inventory', 'entities', 'container', 'stay', 'leave']
const USERNAME = 'RefractBot'

function configFor (m) {
  if (m === 'off') return null
  const lines = ['debug = true']
  if (m === 'trace') lines.push('trace = true', `trace_players = ["${USERNAME}"]`)
  return lines.join('\n') + '\n'
}

// The plugin's own lines, as the server log prefixes them.
const refractLines = (text) => text.split(/\r?\n/).filter(l => l.includes('[refract]'))
const DEBUG_LINE = /\[refract\] (Debug mode is on|debug summary for|  |trace |RefractBot: )/

async function once (client, m) {
  const protocol = toProtocol(client)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-debug-'))
  const config = configFor(m)
  if (config) {
    fs.mkdirSync(path.join(dir, 'plugins', 'refract'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'plugins', 'refract', 'config.toml'), config)
  }
  const logFile = path.join(dir, '..', `${path.basename(dir)}.log`)
  const result = { client: gameVersionOf(protocol), protocol, mode: m, ok: false, problems: [] }
  let backend
  try {
    backend = await startCalcite({ port, plugin: bundle, dir, gamemode: 'creative', copyLogTo: logFile })
    const bot = await runBot({
      port, version: protocol, stages: STAGES, timeoutMs: 20000, stayMs, username: USERNAME,
      console: backend.command, consoleLift: consoleLiftFor('calcite', protocol), log: () => {}
    })
    result.stages = bot.stages.map(s => `${s.name}:${s.ok ? 'pass' : 'FAIL'}`)
    if (!bot.ok) result.problems.push('bot: ' + bot.stages.filter(s => !s.ok).map(s => `${s.name} ${s.error}`).join('; '))
  } catch (e) {
    result.problems.push(e.message)
  } finally {
    if (backend) await backend.stop()
  }
  const text = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
  if (keep) {
    fs.mkdirSync(keep, { recursive: true })
    fs.copyFileSync(logFile, path.join(keep, `${protocol}-${m}.log`))
  }
  fs.rmSync(logFile, { force: true })
  const lines = refractLines(text)
  const debugLines = lines.filter(l => DEBUG_LINE.test(l))
  result.refractLines = lines.length
  result.debugLines = debugLines.length
  result.traceLines = lines.filter(l => l.includes('[refract] trace ')).length
  result.faults = text.split(/\r?\n/).filter(l => /Plugin refract (?:ran (?:out of|over)|panicked)|crash-reports[\\/]plugin-.*refract/.test(l))
  if (result.faults.length) result.problems.push('time-budget or other plugin fault: ' + result.faults[0])
  if (!lines.some(l => /Loaded plugin refract|Refract native translator/.test(l)) && !/Loaded plugin refract /.test(text)) result.problems.push('Refract did not load')
  const summary = lines.filter(l => l.includes('debug summary for'))
  if (m === 'off') {
    if (debugLines.length) result.problems.push('debug output with debug off: ' + debugLines[0])
  } else {
    if (summary.length !== 1) result.problems.push(`expected one debug summary, saw ${summary.length}`)
    if (m === 'trace' && result.traceLines === 0) result.problems.push('no trace lines')
    if (m === 'on' && result.traceLines > 0) result.problems.push('trace lines without trace = true')
  }
  result.excerpt = (m === 'off' ? lines : debugLines.filter(l => !l.includes('] trace ')).concat(debugLines.filter(l => l.includes('] trace ')).slice(0, 40))).map(l => l.replace(/^.*?\[refract\] /, ''))
  result.ok = result.problems.length === 0
  return result
}

const results = []
for (const client of clients) {
  for (const m of modes) {
    process.stderr.write(`[debug-check] ${client} debug ${m}\n`)
    const r = await once(client, m)
    process.stderr.write(`[debug-check] ${client} debug ${m}: ${r.ok ? 'PASS' : 'FAIL ' + r.problems.join(' | ')}\n`)
    results.push(r)
  }
}
const out = JSON.stringify({ ok: results.every(r => r.ok), results }, null, 2) + '\n'
const file = option('--out', null)
if (file) fs.writeFileSync(file, out)
else process.stdout.write(out)
process.exit(results.every(r => r.ok) ? 0 : 1)
