// Checks that a 26.4 client (protocol 778) joins a Calcite server in online mode through the
// Refract plugin, which needs Calcite to derive the session keys from the client's protocol
// version, not its own (upstream/README.md, item 1).
//
//   node upstream/check-online.mjs --calcite <calcite binary> --calcite-src <calcite checkout>
//        [--bundle build/plugin/refract.calcite] [--trusted] [--expect-mismatch]
//
// It starts:
//
// - the harness's stand-in for Mojang's session server (tests/harness/lib/session-server.js), and
//   beside it a stand-in for Mojang's discovery document, which is where a 26.4 server learns the
//   session server's address (`-Dminecraft.api.discovery.host`);
// - Calcite with `online-mode=true`, first without the plugin and then with it;
// - Calcite's own protocol bot (src/rig/session.calx, MIT), built from the checkout with three
//   changes: it speaks protocol 778, it writes `set_game_rule` as 26.4 does, and it answers the
//   server's `key` and `apply_options` packets with the X25519 key exchange, which the bot as
//   Calcite ships it never does (it only logs in offline). A second bot with only the key
//   exchange added, still 779, shows the exchange itself works.
//
// No Mojang client runs here, and the stand-in session server says yes to every name, so this
// shows that both ends derive the same keys and that Calcite asks the session server with the
// hash the client would have joined with. It does not show that Mojang's session server agrees.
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
import { startSessionServer } from '../tests/harness/lib/session-server.js'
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
  results.push(ok)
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

/** Runs the bot's `join` scenario and says what the server made of it. */
async function join (proc, dir, exe, tag) {
  const from = proc.lines.length
  const r = await runSessionBot({ exe, port: ports.backend, scenario: 'join', recordFile: path.join(dir, `${tag}.rec`), logFile: path.join(dir, `${tag}.log`) })
  await new Promise(resolve => setTimeout(resolve, 500))
  const log = proc.lines.slice(from).join('\n')
  return {
    code: r.code,
    chunks: Number(/(\d+) chunks/.exec(r.lines.join('\n'))?.[1] ?? 0),
    log,
    joined: /Bot\[[^\]]*\] logged in/.test(log),
    uuid: /UUID of player Bot is ([0-9a-f-]+)/.exec(log)?.[1] ?? null,
    chatted: /<Bot> hello/.test(log),
    mismatch: /Signature mismatch, potential tampering detected!/.test(log),
    incompatible: /multiplayer\.disconnect\.incompatible|Incompatible client|outdated/i.test(log)
  }
}

if (!fs.existsSync(calcite)) throw new Error('pass --calcite <calcite binary>')
if (!fs.existsSync(path.join(calciteSrc, 'src', 'rig', 'session.calx'))) throw new Error('pass --calcite-src <calcite checkout>')
if (!fs.existsSync(bundle)) throw new Error(`no bundle at ${bundle}: run plugin/build.sh first`)

const bot778 = sessionBot(calciteSrc, 778)
const bot779 = sessionBot(calciteSrc, 779)
const session = await startSessionServer({ port: ports.spare[0] })
const discovery = await startDiscovery(ports.spare[1], session.url)
const asked = (name) => session.requests.filter(q => q.username === name && q.serverId).length
try {
  console.log('# Calcite in online mode without the plugin')
  await withServer({ plugin: false, discovery: discovery.url }, async (proc, dir) => {
    const now = await join(proc, dir, bot779, 'now')
    check('a 26.4.1 bot joins with the key exchange', now.code === 0 && now.joined && now.chunks > 0, `exit ${now.code}, ${now.chunks} chunks, UUID ${now.uuid}`)
    check('and Calcite asked the session server about it', asked('Bot') === 1, `${asked('Bot')} hasJoined requests`)
    const old = await join(proc, dir, bot778, 'old')
    check('a 26.4 bot does not join', !old.joined && asked('Bot') === 1, `exit ${old.code}`)
  })

  console.log('# Calcite in online mode with the plugin')
  const before = asked('Bot')
  await withServer({ plugin: true, discovery: discovery.url }, async (proc, dir) => {
    check('the plugin loads', proc.lines.some(l => /Loaded plugin refract /.test(l)))
    const old = await join(proc, dir, bot778, 'old')
    if (flag('--expect-mismatch')) {
      check('a 26.4 bot is refused', !old.joined, `exit ${old.code}`)
      check('with Calcite\'s "Signature mismatch" line', old.mismatch)
      check('and the session server is never asked', asked('Bot') === before)
    } else {
      check('a 26.4 bot joins with the key exchange, gets its chunks and chats', old.code === 0 && old.joined && old.chunks > 0 && old.chatted, `exit ${old.code}, ${old.chunks} chunks, UUID ${old.uuid}`)
      check('Calcite asked the session server about it', asked('Bot') === before + 1, `${asked('Bot') - before} hasJoined requests`)
      check('no signature mismatch is logged', !old.mismatch)
      const now = await join(proc, dir, bot779, 'now')
      check('a 26.4.1 bot still joins', now.code === 0 && now.joined && now.chunks > 0, `exit ${now.code}, ${now.chunks} chunks`)
    }
  })
} finally {
  await discovery.close()
  await session.close()
}

const failed = results.filter(ok => !ok).length
console.log(`${results.length - failed} passed, ${failed} failed`)
if (!failed && flag('--record') && !flag('--trusted') && !flag('--expect-mismatch')) {
  refresh({ 778: { online: true }, 779: { online: true } })
}
process.exit(failed === 0 ? 0 : 1)
