// Direct online login checks against a local session service, with and without Refract.
//   node upstream/check-online.mjs --calcite <binary> --calcite-src <checkout> [--task <slot>]
//        [--bundle build/plugin/refract.calcite] [--trusted] [--expect-mismatch] [--record]
//
// Calcite's 778 and 779 session bots report the expected hasJoined value to the
// test in memory. Check the lookup and the returned identity on both ends, then
// require a login disconnect when the same service refuses that name. This tests
// Calcite's handling of local replies. No real player accounts are involved.
//
// --expect-mismatch is for a Calcite build from before the change: the 26.4 bot must then be
// refused, with Calcite's "Signature mismatch" line in the log.
//
// Run `npm ci` in tests/harness first. `calx` on PATH must be the toolchain the checkout builds
// with. Every server and bot it starts is stopped before it exits.

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { refresh } from '../tests/harness/lib/compatibility.js'
import { FLAT_LAYERS, installPlugin, removeDir } from '../tests/harness/lib/backend.js'
import { runSessionBot } from '../tests/harness/lib/capture.js'
import { cacheRoot } from '../tests/harness/lib/paths.js'
import { assertFree, portsFor, waitForPort } from '../tests/harness/lib/ports.js'
import { startProcess, waitForLine } from '../tests/harness/lib/proc.js'
import { legacyLogin, loginEvidence, startSession } from './online-session.mjs'
import { sessionBot } from './bot.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback
const calcite = path.resolve(option('--calcite', process.env.REFRACT_CALCITE ?? ''))
const calciteSrc = path.resolve(option('--calcite-src', ''))
const bundle = path.resolve(option('--bundle', path.join(here, '..', 'build', 'plugin', 'refract.calcite')))
const ports = portsFor(option('--task', 'upstream-online'))
const results = []

function check (what, ok, detail = '') {
  results.push(Boolean(ok))
  console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`)
}

/** Mojang's discovery document, pointing at the stand-in session server. */
function startDiscovery (port, verify) {
  const requests = []
  const server = http.createServer((req, res) => {
    requests.push(req.url)
    const json = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (req.url === '/discovery') {
      json({
        environment: 'test',
        discovery: {
          session: { endpoints: { verify: { uri: verify } } },
          authentication: { endpoints: { getPublicKeys: { uri: `http://127.0.0.1:${port}/keys`, validUris: [] } } },
          player: null
        }
      })
    } else if (req.url === '/keys') {
      json({ profilePropertyKeys: [], playerCertificateKeys: [] })
    } else {
      res.writeHead(404).end()
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${port}/discovery`, requests, close: () => new Promise((r) => server.close(() => r())) }))
  })
}

function props (file, values) {
  fs.writeFileSync(file, Object.entries(values).map(([k, v]) => `${k}=${String(v).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/=/g, '\\=')}`).join('\n') + '\n')
}

/** Calcite in online mode, in a throwaway folder. `startCalcite` can't pass it the -D argument. */
async function withServer ({ plugin, discovery }, run) {
  await assertFree([ports.backend])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-online-'))
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  props(path.join(dir, 'server.properties'), {
    'server-ip': '127.0.0.1',
    'server-port': ports.backend,
    'online-mode': true,
    'enforce-secure-profile': false,
    'level-name': 'world',
    'level-seed': 'refract',
    'level-type': 'minecraft:flat',
    'generator-settings': FLAT_LAYERS,
    'generate-structures': false,
    gamemode: 'survival',
    difficulty: 'peaceful',
    'spawn-protection': 0,
    'view-distance': 4,
    'simulation-distance': 4,
    'max-players': 10,
    'network-compression-threshold': 256,
    'rate-limit': 0,
    'sync-chunk-writes': false
  })
  props(path.join(dir, 'calcite.properties'), {
    heartbeat: false,
    'auto-update': 'off',
    'auto-upgrade': false,
    language: 'en',
    ...(plugin && flag('--trusted') ? { 'trusted-plugins': 'refract' } : {})
  })
  if (plugin) installPlugin(dir, bundle)
  const shared = path.join(cacheRoot(), 'calcite-cache')
  if (fs.existsSync(shared)) {
    fs.mkdirSync(path.join(dir, 'cache'), { recursive: true })
    for (const f of fs.readdirSync(shared)) fs.copyFileSync(path.join(shared, f), path.join(dir, 'cache', f))
  }
  const proc = startProcess(calcite, [`-Dminecraft.api.discovery.host=${discovery}`], { cwd: dir, logFile: path.join(dir, 'server.log'), label: 'calcite' })
  try {
    await waitForLine(proc, /Done \([\d.]+s\)!/, 120000, 'Calcite\'s "Done" line')
    await waitForPort(ports.backend, { timeoutMs: 10000, isAlive: proc.alive })
    await run(proc, dir)
  } finally {
    await proc.stop(30000, (c) => c.stdin.write('stop\n'))
    const from = path.join(dir, 'cache')
    if (fs.existsSync(from)) {
      fs.mkdirSync(shared, { recursive: true })
      for (const f of fs.readdirSync(from)) {
        if (/^vanilla-.*\.data$/.test(f) && !fs.existsSync(path.join(shared, f))) fs.copyFileSync(path.join(from, f), path.join(shared, f))
      }
    }
    if (flag('--keep')) console.log(`kept ${dir}`)
    else await removeDir(dir)
  }
}

// Capture the private hasJoined marker in memory only, even under --keep.
async function join (proc, dir, protocol, tag, refuse = false) {
  const attempt = session.begin('Bot', refuse)
  const from = proc.lines.length
  const r = await runSessionBot({
    exe: bots.get(protocol), port: ports.backend, scenario: 'join',
    recordFile: path.join(dir, tag + '.rec')
  })
  const evidence = loginEvidence(protocol, r.record)
  const log = proc.lines.slice(from).join('\n')
  const chunks = Number(/(\d+) chunks/.exec(r.lines.join('\n'))?.[1] ?? 0)
  const joined = /\] logged in/.test(log)
  const chatted = /<Bot> hello/.test(log)
  const mismatch = /Signature mismatch, potential tampering detected!/.test(log)
  const identity = log.includes('UUID of player Bot is ' + attempt.uuid) && /Bot\[[^\]]*\] logged in/.test(log) &&
    evidence.profile?.username === 'Bot' && evidence.profile.uuid === attempt.uuid
  const noPlay = r.code === 0 && evidence.disconnected && !joined && !chatted &&
    !log.includes('UUID of player ') && chunks === 0
  const detail = `exit ${r.code}, ${chunks} chunks, ${attempt.count()} requests`
  const exact = evidence.authenticatedKey && attempt.matches(protocol, r.lines)
  return {
    detail, exact, identity, mismatch,
    played: r.code === 0 && joined && chatted && chunks > 0 && evidence.playing && !mismatch,
    refused: noPlay && evidence.reason === 'multiplayer.disconnect.unverified_username' &&
      !mismatch && log.includes("Username 'Bot' tried to join with an invalid session"),
    incompatible: evidence.reason === 'multiplayer.disconnect.incompatible',
    rejectedLocally: noPlay && attempt.count() === 0
  }
}

function accepted (protocol, result) {
  check(`${protocol} sends exactly one matching hasJoined request`, result.exact, result.detail)
  check(`${protocol} has the session profile on the server and client`, result.identity)
  check(`${protocol} reaches play, gets chunks and chats`, result.played)
  return result.exact && result.identity && result.played
}

// Rejection baseline only. These attempts cannot add to authenticated.
async function legacyRefusal (proc, protocol) {
  const username = 'Probe' + protocol
  const attempt = session.begin(username)
  const from = proc.lines.length
  const r = await legacyLogin(ports.backend, protocol, username)
  const log = proc.lines.slice(from).join('\n')
  const reason = r.kicked && JSON.parse(r.kicked)
  check(`${protocol} gets the plugin's online login refusal`,
    r.ended && !r.error && !r.encryptionRequested &&
    (reason?.text ?? reason) === 'Refract needs a 26.4 or newer client for online authentication.')
  check(`${protocol} has no session lookup, profile or play`,
    attempt.count() === 0 && !r.success && !r.states.includes('configuration') &&
    !r.states.includes('play') && !log.includes('UUID of player ') && !log.includes('] logged in'))
}

if (!fs.existsSync(calcite)) throw new Error('pass --calcite <calcite binary>')
if (!fs.existsSync(path.join(calciteSrc, 'src', 'rig', 'session.calx'))) throw new Error('pass --calcite-src <calcite checkout>')
if (!fs.existsSync(bundle)) throw new Error(`no bundle at ${bundle}: run plugin/build.sh first`)

const bots = new Map([778, 779].map(p => [p, sessionBot(calciteSrc, p, { reportAuthentication: true })]))
const authenticated = {}
const session = await startSession(ports.spare[0])
let discovery
try {
  discovery = await startDiscovery(ports.spare[1], session.url)
  console.log('# Calcite in online mode without the plugin')
  await withServer({ plugin: false, discovery: discovery.url }, async (proc, dir) => {
    accepted(779, await join(proc, dir, 779, 'now'))
    const old = await join(proc, dir, 778, 'old')
    check('778 is incompatible before verification', old.rejectedLocally && old.incompatible, old.detail)
  })

  console.log('# Calcite in online mode with the plugin')
  await withServer({ plugin: true, discovery: discovery.url }, async (proc, dir) => {
    check('the plugin loads', proc.lines.some(l => /Loaded plugin refract /.test(l)))
    for (const protocol of [778, 779]) {
      if (protocol === 778 && flag('--expect-mismatch')) {
        const old = await join(proc, dir, protocol, 'mismatch')
        check('778 fails with a signature mismatch before verification', old.rejectedLocally && old.mismatch, old.detail)
        continue
      }
      const denied = await join(proc, dir, protocol, 'deny-' + protocol, true)
      check(`${protocol} makes one matching request answered with 204`, denied.exact, denied.detail)
      check(`${protocol} gets an invalid-session disconnect without a profile or play`, denied.refused)
      const allowed = await join(proc, dir, protocol, 'allow-' + protocol)
      if (accepted(protocol, allowed)) authenticated[protocol] = { online: true }
    }
    for (const protocol of [776, 777]) await legacyRefusal(proc, protocol)
  })
} finally {
  await discovery?.close()
  await session.close()
}

const failed = results.filter(ok => !ok).length
console.log(`${results.length - failed} passed, ${failed} failed`)
if (!failed && flag('--record') && !flag('--trusted') && !flag('--expect-mismatch')) {
  refresh(authenticated)
}
process.exit(failed === 0 ? 0 : 1)
