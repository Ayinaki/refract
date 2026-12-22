#!/usr/bin/env node
// Refract on a Calcite server with a real Velocity in front of it.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'
import { cli, run, writeJson } from '../lib/cli.js'
import { runBot } from '../lib/bot.js'
import { runModernBot } from '../lib/modern-bot.js'
import { startCalcite } from '../lib/backend.js'
import { leftCleanly, translationFaults } from '../lib/e2e.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { relay, startVelocity, VELOCITY } from '../lib/velocity.js'
import { consoleLiftFor } from '../lib/lift.js'
import { gameVersionOf, toProtocol } from '../lib/versions.js'

const DEFAULT_CLIENTS = '1.8.9,1.12.2,1.13.2,1.16.5,1.19.2,1.20.1,1.20.4,1.21.4,26.3,26.4.1'
const PLAYER_ADDRESS = '127.0.0.2'
const DIRECT = 'This server only lets players in through its Velocity proxy'
const OLD = `${DIRECT}, and that needs Minecraft 1.13 or newer`
const UNSIGNED = "its velocity-secret isn't Velocity's forwarding secret"
const PROXY_OLD = 'only compatible with Minecraft 1.13 and above'

const USAGE = `usage: node bin/velocity.js (--task <name> | --slot <n>) [options]

Starts Calcite with Refract and velocity-forwarding=true, and three Velocity ${VELOCITY.version} in front of it:
one with the server's secret, one with another, and one that forwards the old, unsigned way.
Each client goes through each of them and straight to the server.

  --clients <a,b,...>  client versions, default ${DEFAULT_CLIENTS}
  --stages <a,b,...>   what a client does once in, default login,spawn,chunks,move,chat,leave
  --online-mode        online-mode=true on the server, which it ignores behind Velocity
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --out <file>         where the report goes (default standard output)

Velocity needs Java 25: \`java\`, or REFRACT_JAVA.`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    clients: { type: 'string', default: DEFAULT_CLIENTS },
    stages: { type: 'string', default: 'login,spawn,chunks,move,chat,leave' },
    'online-mode': { type: 'boolean' },
    plugin: { type: 'string' },
    calcite: { type: 'string' },
    out: { type: 'string' }
  })
  const log = m => process.stderr.write(`[velocity] ${m}\n`)
  const task = taskFrom(values)
  const { backend: port, all } = portsFor(task)
  const [, signed, other, legacy, player] = all
  const plugin = values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite')
  const logDir = path.join(cacheRoot(), 'velocity-runs', String(Date.now()))
  fs.mkdirSync(logDir, { recursive: true })
  const clients = values.clients.split(',').map(s => toProtocol(s.trim()))
  const report = { ok: false, velocity: `${VELOCITY.version} build ${VELOCITY.build}`, logDir, results: [], problems: [] }
  const running = []
  const secret = randomBytes(16).toString('hex')
  const logOf = protocol => path.join(logDir, `calcite-${protocol}.log`)
  let calcite
  try {
    const proxy = (at, secret, forwarding, name) => startVelocity({ port: at, backendPort: port, secret, forwarding, copyLogTo: path.join(logDir, `velocity-${name}.log`) })
    const proxies = await Promise.all([
      proxy(signed, secret, 'modern', 'signed'),
      proxy(other, `not ${secret}`, 'modern', 'other-secret'),
      proxy(legacy, secret, 'legacy', 'legacy')
    ])
    running.push(...proxies)
    // What the server answered through a proxy. A client still sending when the proxy closes can
    // have its connection reset with the message unread, so the proxy's log counts too.
    const told = username => proxies.flatMap(p => p.proc.lines)
      .find(l => l.includes(` ${username} (`) && l.includes('disconnected while connecting to calcite: ')) ?? ''
    running.push(await relay({ port: player, to: signed, from: PLAYER_ADDRESS }))
    log('Velocity is up')

    const join = async (way, at, protocol, stages) => {
      const username = `${way}_${protocol}`
      const bot = protocol >= 776 ? runModernBot : runBot
      const r = await bot({ port: at, version: protocol, username, stages, stayMs: 1000, console: calcite.command, consoleLift: consoleLiftFor('calcite', protocol), trace: path.join(logDir, `${username}.txt`) })
      const failed = r.stages.find(s => !s.ok)
      return { way, client: gameVersionOf(protocol), protocol, username, stages: r.stages.map(s => `${s.name}:${s.ok ? 'pass' : 'FAIL'}`), in: r.stages.some(s => s.name === 'login' && s.ok), ok: r.ok, kicked: r.kicked, error: failed ? `${failed.name}: ${failed.error}` : null }
    }
    // Each version gets a new world, with those that are turned away beside the one that's let in.
    for (const protocol of clients) {
      calcite = await startCalcite({ port, calcite: values.calcite, plugin, gamemode: 'creative', forwardingSecret: secret, copyLogTo: logOf(protocol), properties: { 'online-mode': Boolean(values['online-mode']) } })
      if (!calcite.proc.lines.some(l => /Loaded plugin refract /.test(l))) throw new Error('Refract failed to load')
      const asks = protocol >= 393
      const wants = [
        ['signed', player, asks ? null : PROXY_OLD],
        ['other', other, asks ? UNSIGNED : PROXY_OLD],
        ['legacy', legacy, asks ? DIRECT : OLD],
        ['direct', port, asks ? DIRECT : OLD]
      ]
      const got = await Promise.all(wants.map(([way, at, refusal]) => join(way, at, protocol, refusal ? ['login'] : values.stages.split(','))))
      got.forEach((r, i) => {
        r.refusal = wants[i][2]
        r.said = r.kicked ?? (told(r.username) || null)
        const right = r.refusal ? !r.in && Boolean(r.said?.includes(r.refusal)) : r.ok
        // The shorter of the two messages is the start of the longer.
        r.right = right && !(r.refusal === DIRECT && r.said.includes(OLD))
        if (!r.right) report.problems.push(`${r.client} ${r.way}: ${r.error ?? r.kicked ?? 'let in'}`)
        report.results.push(r)
        log(`${r.client} ${r.way}: ${r.right ? 'as expected' : 'WRONG'}, ${r.refusal ? `refused: ${r.said}` : r.ok ? 'played' : r.error}`)
      })
      // The proxy passes the leave on, so it reaches the server a little after the bot is gone.
      const left = got[0].ok && !got[0].refusal
      for (let i = 0; left && i < 50 && !leftCleanly(calcite.proc.lines.join('\n'), got[0].username); i++) await sleep(100)
      await calcite.stop()
      calcite = null
    }
  } catch (e) {
    report.problems.push(e.message)
  } finally {
    if (calcite) await calcite.stop()
    for (const r of running.reverse()) await r.stop()
  }
  const text = clients.map(logOf).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).join('\n')
  const lines = text.split(/\r?\n/)
  for (const r of report.results) {
    if (!r.refusal) {
      // Only what the proxy forwarded has this address.
      r.forwarded = lines.some(l => l.includes(`${r.username}[/${PLAYER_ADDRESS}:`) && l.includes('logged in'))
      if (r.ok && !r.forwarded) report.problems.push(`${r.client}: the server doesn't have the address the proxy forwarded`)
      if (r.ok && !leftCleanly(text, r.username)) report.problems.push(`${r.client}: no clean leave in the log`)
    } else if (lines.some(l => l.includes(`${r.username}[/`) && l.includes('logged in'))) {
      report.problems.push(`${r.client} ${r.way}: the server let the player in`)
    } else if (r.refusal !== PROXY_OLD && r.refusal !== OLD) {
      r.logged = lines.filter(l => l.includes(`Disconnecting ${r.username} (`)).length
      if (r.logged !== 1) report.problems.push(`${r.client} ${r.way}: ${r.logged} lines in the log`)
    }
  }
  // An old client is turned away before it gives its name, so these are counted together.
  const old = report.results.filter(r => r.refusal === OLD).length
  const said = lines.filter(l => l.includes('Disconnecting /') && l.includes(OLD)).length
  if (said !== old) report.problems.push(`${old} old clients turned away, ${said} lines in the log`)
  report.problems.push(...translationFaults(text))
  report.ok = report.problems.length === 0
  writeJson(values.out, report)
  for (const p of report.problems) log(p)
  return report.ok ? 0 : 1
})
