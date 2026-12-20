// Checks Calcite's protocol translation calls (plugin API 1.3) against a real server and world,
// with the probe plugin beside this file:
//
// - a connection claimed with `connection_translate` hands its translator every packet the
//   client is sent, in order: the probe's count and hash of its clientbound frame calls, per
//   protocol state, must equal the count and hash of what the client received;
// - the same holds when the probe replaces every frame with itself (`--mode replace`), cancels
//   every frame and sends it again with `frame_emit` (`--mode emit`), or puts a packet of its own
//   before every configuration and play packet (`--mode marker`);
// - the probe can speak the login itself, offline, with Calcite waiting for the client's
//   acknowledgement (`--mode own-login`) or going straight on (`--mode own-login-config`);
// - the probe's private connection state survives from the handshake to the close, and its
//   `config.toml` reads in the handshake call;
// - a status ping is claimed and its frames handed over as well;
// - `connection_disconnect` at the handshake refuses a client with the plugin's own text.
//
//   node upstream/probe/check-frames.mjs --calcite <calcite binary> --calcite-src <calcite checkout>
//        [--mode hash|replace|emit|marker|own-login|own-login-config|slow] [--scenarios join,clicks]
//        [--online] [--dupe]
//
// The client is Calcite's protocol bot as a 26.4 client (upstream/bot.mjs). With --online the
// server runs in online mode against the harness's local session server, as check-online.mjs
// does. Run `npm ci` in tests/harness first; `calx` on PATH must be the toolchain the checkout
// builds with. Every server and bot it starts is stopped before it exits.

import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { FLAT_LAYERS, removeDir } from '../../tests/harness/lib/backend.js'
import { parseSessionRecord, runSessionBot, RECORD_STATES } from '../../tests/harness/lib/capture.js'
import { encodeVarInt, framePacket, readVarInt } from '../../tests/harness/lib/framing.js'
import { cacheRoot } from '../../tests/harness/lib/paths.js'
import { assertFree, portsFor, waitForPort } from '../../tests/harness/lib/ports.js'
import { startProcess, waitForLine } from '../../tests/harness/lib/proc.js'
import { startSessionServer } from '../../tests/harness/lib/session-server.js'
import { sessionBot } from '../bot.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback
const calcite = path.resolve(option('--calcite', process.env.REFRACT_CALCITE ?? ''))
const calciteSrc = path.resolve(option('--calcite-src', ''))
const scenarios = option('--scenarios', 'join').split(',')
const mode = option('--mode', 'hash')
const MODES = ['hash', 'replace', 'emit', 'marker', 'own-login', 'slow', 'own-login-config']
const ports = portsFor(option('--task', 'upstream-frames'))
const results = []

function check (what, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`)
}

/** Builds the probe against the checkout's SDK and packs it with the Calcite binary. */
function buildProbe () {
  const sdk = path.join(here, 'sdk')
  fs.rmSync(sdk, { recursive: true, force: true })
  fs.cpSync(path.join(calciteSrc, 'plugins', 'sdk'), sdk, { recursive: true })
  const win = process.platform === 'win32'
  const ext = win ? 'dll' : process.platform === 'darwin' ? 'dylib' : 'so'
  const osName = win ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const out = path.join(here, '..', '..', 'build', 'probe')
  const stage = path.join(out, 'refract_probe')
  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(path.join(stage, 'native'), { recursive: true })
  fs.copyFileSync(path.join(here, 'plugin.toml'), path.join(stage, 'plugin.toml'))
  execFileSync('calx', ['build', '--plugin', '--release', 'refract_probe.calx'], { cwd: here, stdio: 'inherit' })
  const lib = [path.join(here, `refract_probe.${ext}`), path.join(here, `librefract_probe.${ext}`)].find(f => fs.existsSync(f))
  fs.renameSync(lib, path.join(stage, 'native', `${osName}-${arch}.${ext}`))
  for (const junk of ['h', 'lib', 'pdb', 'exp']) fs.rmSync(path.join(here, `refract_probe.${junk}`), { force: true })
  execFileSync(calcite, ['--pack-plugin', 'refract_probe'], { cwd: out, stdio: 'inherit' })
  return path.join(out, 'refract_probe.calcite')
}

function props (file, values) {
  fs.writeFileSync(file, Object.entries(values).map(([k, v]) => `${k}=${String(v).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/=/g, '\\=')}`).join('\n') + '\n')
}

function startDiscovery (port, verify) {
  const server = http.createServer((req, res) => {
    const json = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (req.url === '/discovery') {
      json({ environment: 'test', discovery: { session: { endpoints: { verify: { uri: verify } } }, authentication: { endpoints: { getPublicKeys: { uri: `http://127.0.0.1:${port}/keys`, validUris: [] } } }, player: null } })
    } else if (req.url === '/keys') {
      json({ profilePropertyKeys: [], playerCertificateKeys: [] })
    } else {
      res.writeHead(404).end()
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${port}/discovery`, close: () => new Promise((r) => server.close(() => r())) }))
  })
}

async function withServer (bundle, extraArgs, run) {
  await assertFree([ports.backend])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-frames-'))
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  props(path.join(dir, 'server.properties'), {
    'server-ip': '127.0.0.1',
    'server-port': ports.backend,
    'online-mode': flag('--online'),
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
  props(path.join(dir, 'calcite.properties'), { heartbeat: false, 'auto-update': 'off', 'auto-upgrade': false, language: 'en' })
  fs.mkdirSync(path.join(dir, 'plugins'))
  fs.copyFileSync(bundle, path.join(dir, 'plugins', 'refract_probe.calcite'))
  fs.writeFileSync(path.join(dir, 'plugins', 'capabilities.toml'), '[plugins.refract_probe]\ngrant = ["raw_packets"]\n')
  fs.mkdirSync(path.join(dir, 'plugins', 'refract_probe'))
  fs.writeFileSync(path.join(dir, 'plugins', 'refract_probe', 'config.toml'), `mode = "${mode}"\n`)
  const shared = path.join(cacheRoot(), 'calcite-cache')
  if (fs.existsSync(shared)) {
    fs.mkdirSync(path.join(dir, 'cache'), { recursive: true })
    for (const f of fs.readdirSync(shared)) fs.copyFileSync(path.join(shared, f), path.join(dir, 'cache', f))
  }
  const proc = startProcess(calcite, extraArgs, { cwd: dir, logFile: path.join(dir, 'server.log'), label: 'calcite' })
  try {
    await waitForLine(proc, /Done \([\d.]+s\)!/, 120000, 'Calcite\'s "Done" line')
    await waitForPort(ports.backend, { timeoutMs: 10000, isAlive: proc.alive })
    await run(proc, dir)
  } finally {
    await proc.stop(30000, (c) => c.stdin.write('stop\n'))
    if (flag('--keep')) console.log(`kept ${dir}`)
    else await removeDir(dir)
  }
}

function string (s) {
  const b = Buffer.from(s, 'utf8')
  return Buffer.concat([encodeVarInt(b.length), b])
}

/** Logs in by hand as `protocol` and returns the first packet the server sends back. */
function firstReply (protocol) {
  return new Promise((resolve) => {
    const socket = net.connect(ports.backend, '127.0.0.1')
    let buf = Buffer.alloc(0)
    const done = (v) => { socket.destroy(); resolve(v) }
    const p = Buffer.alloc(2)
    p.writeUInt16BE(ports.backend)
    socket.on('connect', () => {
      socket.write(framePacket(0, Buffer.concat([encodeVarInt(protocol), string('localhost'), p, encodeVarInt(2)])))
      socket.write(framePacket(0, Buffer.concat([string(`Hand${protocol}`), Buffer.alloc(16)])))
    })
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d])
      const len = readVarInt(buf, 0)
      if (len && buf.length >= len.size + len.value) done(Buffer.from(buf.subarray(len.size, len.size + len.value)))
    })
    socket.on('close', () => done(null))
    socket.on('error', () => done(null))
    setTimeout(() => done(null), 8000)
  })
}

/** Pings by hand as `protocol` and returns the status JSON and whether the pong came back. */
function statusPing (protocol) {
  return new Promise((resolve) => {
    const socket = net.connect(ports.backend, '127.0.0.1')
    let buf = Buffer.alloc(0)
    let status = null
    const done = (v) => { socket.destroy(); resolve(v) }
    const p = Buffer.alloc(2)
    p.writeUInt16BE(ports.backend)
    socket.on('connect', () => {
      socket.write(framePacket(0, Buffer.concat([encodeVarInt(protocol), string('localhost'), p, encodeVarInt(1)])))
      socket.write(framePacket(0, Buffer.alloc(0)))
    })
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d])
      for (;;) {
        const len = readVarInt(buf, 0)
        if (!len || buf.length < len.size + len.value) return
        const packet = buf.subarray(len.size, len.size + len.value)
        buf = buf.subarray(len.size + len.value)
        if (status === null) {
          const text = readVarInt(packet, 1)
          status = JSON.parse(packet.subarray(1 + text.size, 1 + text.size + text.value).toString('utf8'))
          socket.write(framePacket(1, Buffer.from('0102030405060708', 'hex')))
        } else {
          return done({ status, pong: packet.length === 9 && packet[0] === 1 && packet.subarray(1).toString('hex') === '0102030405060708' })
        }
      }
    })
    socket.on('close', () => done({ status, pong: false }))
    socket.on('error', () => done({ status, pong: false }))
    setTimeout(() => done({ status, pong: false }), 8000)
  })
}

/** The first line from index `from` on that matches `re`, or '' after `timeoutMs`. */
async function lineAfter (proc, from, re, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const hit = proc.lines.slice(from).find(l => re.test(l))
    if (hit) return hit
    if (Date.now() > deadline || !proc.alive()) return ''
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

const MARKER = Buffer.concat([string('refract:probe')])

/** Whether a recorded packet is the probe's marker: a custom payload on `refract:probe`. */
function isMarker (e) {
  const id = e.state === 'configuration' ? 1 : e.state === 'play' ? 25 : -1
  return e.payload[0] === id && e.payload.subarray(1, 1 + MARKER.length).equals(MARKER)
}

/**
 * FNV-1a over each packet's ID and body in order, and their count, per state: what the probe
 * keeps. The probe's markers are left out, and counted: `paired` is whether every packet but
 * them came right after a marker, and every marker but the last was followed by a packet.
 */
function received (record) {
  const mask = (1n << 64n) - 1n
  const out = {}
  let afterMarker = false
  for (const e of parseSessionRecord(record)) {
    if (!e.state) continue
    const s = out[e.state] ??= { count: 0, hash: 0xCBF29CE484222325n, markers: 0, paired: true }
    if (isMarker(e)) {
      if (afterMarker) s.paired = false
      s.markers++
      afterMarker = true
      continue
    }
    if (!afterMarker && e.state !== 'login') s.paired = false
    afterMarker = false
    s.count++
    for (const b of e.payload) s.hash = ((s.hash ^ BigInt(b)) * 0x100000001B3n) & mask
  }
  return out
}

/** The probe's totals from its log line: `{ state: { direction: { count, hash } } }`. */
function probed (line) {
  const out = {}
  for (const m of line.matchAll(/(\d)\/(\d)=(\d+):(\d+)/g)) {
    (out[RECORD_STATES[Number(m[1])]] ??= {})[m[2] === '1' ? 'clientbound' : 'serverbound'] = { count: Number(m[3]), hash: BigInt(m[4]) }
  }
  return out
}

const RING = 1024

/** The probe's last hashes of the clientbound play stream, by count modulo RING. */
function ring (line) {
  return (/ ring((?: \d+)+)/.exec(line)?.[1] ?? '').trim().split(' ').map(BigInt)
}

if (!MODES.includes(mode)) throw new Error(`--mode is one of ${MODES.join(', ')}`)
if (!fs.existsSync(calcite)) throw new Error('pass --calcite <calcite binary>')
if (!fs.existsSync(path.join(calciteSrc, 'src', 'rig', 'session.calx'))) throw new Error('pass --calcite-src <calcite checkout>')

const bundle = buildProbe()
const bot = sessionBot(calciteSrc, 778)
const session = flag('--online') ? await startSessionServer({ port: ports.spare[0] }) : null
const discovery = session ? await startDiscovery(ports.spare[1], session.url) : null
try {
  await withServer(bundle, discovery ? [`-Dminecraft.api.discovery.host=${discovery.url}`] : [], async (proc, dir) => {
    check('the probe loads', proc.lines.some(l => /Loaded plugin refract_probe /.test(l)))

    const refusal = await firstReply(777)
    const text = refusal ? refusal.toString('latin1') : ''
    check('a 777 login is refused with the probe\'s own text', refusal !== null && readVarInt(refusal, 0).value === 0 && text.includes('Refract probe: this server takes 26.4 and 26.4.1'), JSON.stringify(text.replace(/[^\x20-\x7e]+/g, ' ')))

    {
      const from = proc.lines.length
      const ping = await statusPing(778)
      const line = await lineAfter(proc, from, /\[refract_probe\] probe: closed/, 15000)
      check('a 26.4 status ping is answered through the probe', ping.status !== null && ping.pong, `version ${JSON.stringify(ping.status?.version)}`)
      const seen = probed(line).status
      check('status: the translator was handed both requests and both answers', seen?.serverbound?.count === 2 && seen?.clientbound?.count === 2, line.replace(/^.*probe: /, '').replace(/ ring.*$/, ''))
    }

    if (flag('--dupe')) {
      // A second login of a player who is in the world: vanilla, and Calcite, hold the second
      // login until the first player is gone, then let it in.
      const start = proc.lines.length
      const first = runSessionBot({ exe: bot, port: ports.backend, scenario: 'watch', recordFile: path.join(dir, 'first.rec'), logFile: path.join(dir, 'first.log') })
      await waitForLine(proc, /Bot\[[^\]]*\] logged in/, 30000, 'the first bot in the world')
      const from = proc.lines.length
      const second = await runSessionBot({ exe: bot, port: ports.backend, scenario: 'join', recordFile: path.join(dir, 'second.rec'), logFile: path.join(dir, 'second.log'), timeoutMs: 60000 })
      await first
      // Both connections' close calls, so the scenarios below don't take one of them for theirs.
      for (const deadline = Date.now() + 40000; Date.now() < deadline && proc.lines.slice(start).filter(l => /probe: closed/.test(l)).length < 2;) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      const log = proc.lines.slice(from).join('\n')
      check('a second login of a player in the world takes their place', second.code === 0 && /Bot\[[^\]]*\] logged in/.test(log), `exit ${second.code}; ${proc.lines.slice(from).filter(l => /Bot|lost connection|Disconnect/i.test(l) && !/probe: closed/.test(l)).slice(0, 6).join(' | ')}`)
    }

    proc.child.stdin.write('op Bot\n')
    for (const scenario of scenarios) {
      const from = proc.lines.length
      const r = await runSessionBot({ exe: bot, port: ports.backend, scenario, recordFile: path.join(dir, `${scenario}.rec`), logFile: path.join(dir, `${scenario}.log`) })
      const line = await lineAfter(proc, from, /\[refract_probe\] probe: closed/, 15000)
      const log = proc.lines.slice(from).join('\n')
      check(`the 26.4 bot runs "${scenario}"`, r.code === 0 && /Bot\[[^\]]*\] logged in/.test(log), `exit ${r.code}`)
      check('the probe claimed its connection and read its config', log.includes(`[refract_probe] probe: claimed a 778 connection, mode ${MODES.indexOf(mode)}, intent 2`))
      if (mode.startsWith('own-login')) check('the probe completed the login itself', /probe: completed the login itself/.test(log))
      check('the probe was told the connection closed, with its state kept', /kept 8347 bytes/.test(line), line.replace(/^.*probe: /, '').replace(/ ring.*$/, ''))
      check('the probe logged no unexpected frame call', !/probe: unexpected/.test(log))

      const got = r.record ? received(r.record) : {}
      const seen = probed(line)
      for (const state of ['login', 'configuration', 'play']) {
        const client = got[state] ?? { count: 0, hash: 0n, markers: 0, paired: true }
        const plugin = seen[state]?.clientbound ?? { count: 0, hash: 0n }
        if (mode.startsWith('own-login') && state === 'login') {
          // Calcite sends nothing in a login the translator speaks: the client's packets
          // (`setup_compression` where the probe sets it up, and `login_finished`) are the
          // probe's own.
          check('login: the client was sent the probe\'s packets and none of Calcite\'s', client.count === (mode === 'own-login' ? 2 : 1) && plugin.count === 0, `client ${client.count} packets, translator ${plugin.count} frames; ${seen[state]?.serverbound?.count ?? 0} serverbound frames`)
          continue
        }
        if (mode === 'marker' && state !== 'login') {
          check(`${state}: the client was sent a marker before every packet`, client.paired && (client.markers === client.count || client.markers === client.count + 1), `${client.markers} markers, ${client.count} packets`)
        }
        // The server may still be sending when the client hangs up, so the translator can be
        // handed a few frames the client never read: then the probe's hash as it stood at the
        // client's count is the one to compare.
        const tail = plugin.count - client.count
        const then = state === 'play' && tail > 0 && tail < RING ? ring(line)[client.count % RING] : plugin.hash
        check(`${state}: the translator was handed every packet the client received, in order`,
          client.count > 0 && tail >= 0 && tail < RING && (tail === 0 || state === 'play') && client.hash === then,
          `client ${client.count} packets, translator ${plugin.count} frames${tail > 0 ? ` (${tail} after the client stopped reading)` : ''}${client.hash !== then ? ', hashes differ' : ''}; ${seen[state]?.serverbound?.count ?? 0} serverbound frames`)
      }
    }
  })
} finally {
  if (discovery) await discovery.close()
  if (session) await session.close()
}

const failed = results.filter(ok => !ok).length
console.log(`${results.length - failed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
