// Checks the packed plugin against a real Calcite server, with and without it installed:
//
// - the plugin loads and logs its line;
// - status and login checks plus compressed scripted joins for 26.2 (776) and 26.3 (777);
// - with --bot: Calcite's own protocol bot (src/rig/session.calx, MIT), built from $REF/calcite
//   with its protocol set to 778 and its `set_game_rule` written as 26.4 writes it, runs the
//   `join` and `rule-quoted` scenarios. This is the closest thing to a 26.4 client the harness
//   has: mineflayer stops at 26.1, and no vanilla 26.4 client runs here.
//
//   node plugin/check.mjs [--bundle build/plugin/refract.calcite] [--trusted] [--bot]
//
// Run `npm ci` in tests/harness first, and set REF (AGENT_GUIDE.md). --trusted lists the plugin
// in `trusted-plugins`, which Calcite builds before #1189 need for any prebuilt native plugin.
// Every server and bot it starts is stopped before it exits. Exits 0 only if every check passed.

import fs from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import net from 'node:net'
import { inflateSync } from 'node:zlib'
import { loadVersion } from '../tests/harness/lib/versions.js'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { startCalcite } from '../tests/harness/lib/backend.js'
import { ensureSessionBot, parseSessionRecord, runSessionBot } from '../tests/harness/lib/capture.js'
import { encodeVarInt, framePacket, readVarInt } from '../tests/harness/lib/framing.js'
import { cacheRoot, refRoot } from '../tests/harness/lib/paths.js'
import { PROTOCOLS } from '../tests/harness/lib/versions.js'
import { minimum, refresh } from '../tests/harness/lib/compatibility.js'
import { portsFor } from '../tests/harness/lib/ports.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const bundle = path.resolve(args.includes('--bundle') ? args[args.indexOf('--bundle') + 1] : path.join(here, '..', 'build', 'plugin', 'refract.calcite'))
const port = portsFor('plugin-check').backend
const results = []

function check (what, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`)
}

function string (s) {
  const b = Buffer.from(s, 'utf8')
  return Buffer.concat([encodeVarInt(b.length), b])
}

function handshake (protocol, intention) {
  const p = Buffer.alloc(2)
  p.writeUInt16BE(port)
  return framePacket(0, Buffer.concat([encodeVarInt(protocol), string('localhost'), p, encodeVarInt(intention)]))
}

/** Sends `packets` and collects packet bodies (ID first) until `want` arrive or the server closes. */
function talk (packets, want) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1')
    let buf = Buffer.alloc(0)
    const got = []
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      socket.destroy()
      resolve(got)
    }
    socket.on('connect', () => { for (const p of packets) socket.write(p) })
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d])
      for (;;) {
        const len = readVarInt(buf, 0)
        if (!len || buf.length < len.size + len.value) break
        got.push(Buffer.from(buf.subarray(len.size, len.size + len.value)))
        buf = buf.subarray(len.size + len.value)
        if (got.length >= want) return done()
      }
    })
    socket.on('close', done)
    socket.on('error', done)
    const timer = setTimeout(done, 8000)
  })
}

/** The first string in a packet body after its ID: the status JSON, or a disconnect reason. */
function firstString (body) {
  const id = readVarInt(body, 0)
  const len = readVarInt(body, id.size)
  return body.subarray(id.size + len.size, id.size + len.size + len.value).toString('utf8')
}

/** The `version` object of the status a client of `protocol` is sent, as "name/protocol". */
async function status (protocol) {
  const got = await talk([handshake(protocol, 1), framePacket(0, Buffer.alloc(0))], 1)
  if (!got[0]) return null
  const v = JSON.parse(firstString(got[0])).version
  return `${v?.name}/${v?.protocol}`
}

/** 'in' if login got past the version check (two login packets, no disconnect), else the reason. */
async function login (protocol) {
  const got = await talk([handshake(protocol, 2), framePacket(0, Buffer.concat([string(`Hand${protocol}`), Buffer.alloc(16)]))], 2)
  if (got.length === 0) return 'nothing'
  if (readVarInt(got[0], 0).value === 0) return firstString(got[0])
  return got.length === 2 ? 'in' : 'cut off'
}

// Mineflayer lacks these releases. Drive a compressed login, configuration,
// teleport and chunk acknowledgement with their own packet tables.
async function joinSupplement (protocol) {
  const schema = loadVersion(protocol).protocolJson
  const names = (state, bound) => schema[state][bound].types.packet[1][0].type[1].mappings
  let state = 'login'
  let compressed = false
  let joined = false
  let positioned = false
  let chunks = 0
  const socket = net.connect(port, '127.0.0.1')
  const timeout = setTimeout(() => socket.destroy(new Error('join timed out in ' + state)), 15000)
  function send (name, body = Buffer.alloc(0)) {
    const entry = Object.entries(names(state, 'toServer')).find(([, n]) => n === name)
    if (!entry) throw new Error('no ' + name + ' in ' + state)
    const payload = Buffer.concat([encodeVarInt(Number(entry[0])), body])
    const frame = compressed ? Buffer.concat([Buffer.of(0), payload]) : payload
    socket.write(Buffer.concat([encodeVarInt(frame.length), frame]))
  }
  try {
    socket.write(handshake(protocol, 2))
    send('login_start', Buffer.concat([string('Probe' + protocol), Buffer.alloc(16)]))
    let buffer = Buffer.alloc(0)
    for await (const data of socket) {
      buffer = Buffer.concat([buffer, data])
      for (;;) {
        const size = readVarInt(buffer, 0)
        if (!size || buffer.length < size.size + size.value) break
        let frame = buffer.subarray(size.size, size.size + size.value)
        buffer = buffer.subarray(size.size + size.value)
        if (compressed) {
          const length = readVarInt(frame, 0)
          frame = frame.subarray(length.size)
          if (length.value) frame = inflateSync(frame, { maxOutputLength: 8388608 })
        }
        const id = readVarInt(frame, 0)
        const body = frame.subarray(id.size)
        const name = names(state, 'toClient')['0x' + id.value.toString(16).padStart(2, '0')]
        if (!name || name.includes('disconnect')) throw new Error(state + ' unexpected packet ' + id.value)
        if (name === 'compress') compressed = true
        if (name === 'success') { send('login_acknowledged'); state = 'configuration' }
        if (name === 'select_known_packs') send('select_known_packs', Buffer.of(0))
        if (name === 'finish_configuration') { send(name); state = 'play' }
        if (name === 'keep_alive') send(name, body)
        if (name === 'ping') send('pong', body)
        if (name === 'login') joined = true
        if (name === 'position') {
          send('teleport_confirm', encodeVarInt(readVarInt(body, 0).value))
          positioned = true
        }
        if (name === 'map_chunk') chunks++
        if (name === 'chunk_batch_finished') {
          const rate = Buffer.alloc(4)
          rate.writeFloatBE(8)
          send('chunk_batch_received', rate)
          if (compressed && joined && positioned && chunks > 0) return chunks
        }
      }
    }
    throw new Error('disconnected in ' + state)
  } finally {
    clearTimeout(timeout)
    socket.destroy()
  }
}

/** Calcite's session bot, built once from $REF/calcite and patched to speak as 26.4. */
function bot778 () {
  const exe = path.join(cacheRoot(), 'calcite-session-778', process.platform === 'win32' ? 'session.exe' : 'session')
  if (fs.existsSync(exe)) return exe
  const ref = refRoot()
  if (!ref) throw new Error('--bot needs REF, the reference folder with the Calcite checkout')
  const src = path.join(cacheRoot(), 'calcite-src-778')
  fs.rmSync(src, { recursive: true, force: true })
  fs.mkdirSync(path.join(src, 'bench'), { recursive: true })
  fs.cpSync(path.join(ref, 'calcite', 'src'), path.join(src, 'src'), { recursive: true })
  fs.cpSync(path.join(ref, 'calcite', 'bench', 'properties'), path.join(src, 'bench', 'properties'), { recursive: true })
  fs.copyFileSync(path.join(ref, 'calcite', 'calx.toml'), path.join(src, 'calx.toml'))
  patch(path.join(src, 'src', 'protocol', 'ids.calx'), 'pub const PROTOCOL_VERSION: i32 = 779', 'pub const PROTOCOL_VERSION: i32 = 778')
  // 26.4 names a game rule by its identifier, where 26.4.1 sends its ID (docs/steps/diff/s778_779.md).
  patch(path.join(src, 'src', 'protocol', 'play.calx'),
    /( {4}fn write\(self, w: mut Writer\) \{\n {8}let rules = builtin_entries\(66\)\n[\s\S]*?w\.refuse\("Game rule \{self\.rule\.to_string\(\)\} isn't registered"\)\n {4}\})/,
    '    fn write(self, w: mut Writer) {\n        w.string(self.rule.to_string(), 32767)\n        w.string(self.value, 32767)\n    }')
  fs.mkdirSync(path.dirname(exe), { recursive: true })
  console.log(`building Calcite's session bot as 26.4 into ${exe}`)
  execFileSync('calx', ['build', '--release', 'src/rig/session.calx', '-o', exe], { cwd: src, stdio: 'inherit' })
  return exe
}

function patch (file, from, to) {
  const text = fs.readFileSync(file, 'utf8')
  const next = text.replace(from, to)
  if (next === text) throw new Error(`can't patch ${file}: Calcite's source has changed; update plugin/check.mjs`)
  fs.writeFileSync(file, next)
}

/** The text of every system chat message in a session record, as the record holds it. */
function recordText (file) {
  if (!fs.existsSync(file)) return ''
  return parseSessionRecord(fs.readFileSync(file))
    .filter(e => e.state === 'play')
    .map(e => e.payload.toString('latin1').replace(/[^\x20-\x7e]+/g, ' '))
    .join('\n')
}

async function withServer (plugin, run, { denyPackets = false, strict = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-'))
  if (denyPackets) {
    fs.mkdirSync(path.join(dir, 'plugins'))
    fs.writeFileSync(path.join(dir, 'plugins', 'capabilities.toml'), '[plugins.refract]\ndeny = ["raw_packets"]\n')
  }
  const lines = []
  const server = await startCalcite({
    port,
    dir,
    plugin: plugin ? bundle : null,
    calciteProperties: {
      ...(strict ? { 'require-trusted-plugins': true } : {}),
      ...(plugin && flag('--trusted') ? { 'trusted-plugins': 'refract' } : {})
    },
    onLine: (l) => lines.push(l)
  })
  try {
    // On Linux and macOS the supervisor accepts TCP before its first status is
    // available. Wait only for an empty native reply, never retry a wrong version.
    if (process.platform !== 'win32') {
      const deadline = Date.now() + 8000
      let native
      while ((native = await status(779)) === null && Date.now() < deadline) await delay(100)
      if (native !== '26.4.1/779') throw new Error(`Calcite startup status was ${native}`)
    }
    await run(server, lines, dir)
  } finally {
    await server.stop()
  }
}

async function runBot (server, lines, dir, exe, scenario) {
  server.command('op Bot')
  const r = await runSessionBot({ exe, port, scenario, recordFile: path.join(dir, `${scenario}.rec`), logFile: path.join(dir, `${scenario}.log`) })
  const chunks = Number(/(\d+) chunks/.exec(r.lines.join('\n'))?.[1] ?? 0)
  return { code: r.code, chunks, text: recordText(path.join(dir, `${scenario}.rec`)), log: lines.join('\n') }
}

if (!fs.existsSync(bundle)) throw new Error(`no bundle at ${bundle}: run plugin/build.sh first`)
const exe = flag('--bot') ? bot778() : null
const incompatible = 'multiplayer.disconnect.incompatible'

console.log('# Calcite without the plugin')
await withServer(false, async (server, lines, dir) => {
  check('status as 778 is 26.4.1/779', await status(778) === '26.4.1/779')
  const old = await login(778)
  check('login as 778 is refused', old.includes(incompatible), old)
  check('login as 779 gets in', await login(779) === 'in')
  if (exe) {
    const r = await runBot(server, lines, dir, exe, 'join')
    check('the 26.4 bot does not join', !/Bot\[[^\]]*\] logged in/.test(lines.join('\n')) && r.text === '', `exit ${r.code}`)
  }
})

if (!flag('--trusted') && process.env.REFRACT_EXPLICIT_GRANT !== '1') {
  console.log('# Operator restrictions on the same bundle')
  await withServer(true, async (server, lines) => {
    const log = lines.join('\n')
    check('denying raw_packets prevents translation', /refract.*missing_capability/.test(log) &&
      !/Loaded plugin refract /.test(log) && await status(778) === '26.4.1/779')
  }, { denyPackets: true })
  await withServer(true, async (server, lines) => {
    const log = lines.join('\n')
    check('strict mode refuses an untrusted native bundle', /refract.*trusted-plugins/.test(log) &&
      !/Loaded plugin refract /.test(log) && await status(778) === '26.4.1/779')
  }, { strict: true })
}

console.log('# Calcite with the plugin')
await withServer(true, async (server, lines, dir) => {
  const log = lines.join('\n')
  check('the plugin loads', /Loaded plugin refract /.test(log))
  check('the plugin logs its line', /\[refract\] Refract native translator for protocol 779/.test(log))
  check('status as 778 is 26.4.1/778', await status(778) === '26.4.1/778')
  check('status as 779 is 26.4.1/779', await status(779) === '26.4.1/779')
  check('status as 777 advertises the client protocol', await status(777) === '26.4.1/777')
  check('login as 778 gets in', await login(778) === 'in')
  check('login as 779 gets in', await login(779) === 'in')
  check('login as 777 gets in', await login(777) === 'in')
  check('login as 776 gets in', await login(776) === 'in')
  for (const protocol of [776, 777]) {
    try {
      const chunks = await joinSupplement(protocol)
      check('protocol ' + protocol + ' reaches play and receives chunks', chunks > 0, String(chunks))
    } catch (e) {
      check('protocol ' + protocol + ' reaches play and receives chunks', false, e.message)
    }
  }
  const other = await login(PROTOCOLS.findLast(id => id < minimum) ?? minimum - 1)
  check('a client below the implemented range is refused', other.includes('multiplayer.disconnect.outdated_client') || other.includes(incompatible), other)
  if (exe) {
    const join = await runBot(server, lines, dir, exe, 'join')
    check('the 26.4 bot joins, gets its chunks and chats', join.code === 0 && join.chunks > 0 && /Bot\[[^\]]*\] logged in/.test(join.log) && /<Bot> hello/.test(join.log), `exit ${join.code}, ${join.chunks} chunks`)
    const rules = await runBot(server, lines, dir, exe, 'rule-quoted')
    const set = (rule, value) => new RegExp(`with ${rule} ${value} translate commands\\.gamerule\\.set`).test(rules.text)
    check('its set_game_rule sets keep_inventory to true', set('keep_inventory', 'true'))
    check('then to false', set('keep_inventory', 'false'))
    check('and max_minecart_speed to 20', set('max_minecart_speed', '20'))
    check('the plugin logged no problem', !/\[refract\] Translation error/.test(rules.log))
  }
})

if (exe) {
  const nativeBot = ensureSessionBot()
  await withServer(true, async (server, lines, dir) => {
    const native = await runBot(server, lines, dir, nativeBot, 'join')
    check('the native 26.4.1 bot reaches chunks', native.code === 0 && native.chunks > 0, String(native.chunks))
  })
}

const failed = results.filter(ok => !ok).length
console.log(`${results.length - failed} passed, ${failed} failed`)
if (flag('--record') && !failed && !flag('--trusted')) {
  const results = { 776: { join: true }, 777: { join: true } }
  if (exe) {
    results[778] = { join: true }
    results[779] = { join: true }
  }
  refresh(results)
}
process.exit(failed === 0 ? 0 : 1)
