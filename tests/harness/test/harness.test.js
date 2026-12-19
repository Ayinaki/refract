import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { encodeVarInt, readVarInt, splitFrames, scanFrames, frame, framePacket } from '../lib/framing.js'
import { loadVersion, toProtocol, gameVersionOf, PROTOCOLS } from '../lib/versions.js'
import { packetTable, serializePacket } from '../lib/protocol.js'
import { validateStream } from '../lib/validate.js'
import { synthAll, synthPacket } from '../lib/synth.js'
import { portsFor, slotFor, assertFree, PortInUseError, BASE, SIZE, SLOTS } from '../lib/ports.js'
import { parseSessionRecord, convertRecord } from '../lib/capture.js'
import { buildFixture } from '../lib/fixtures.js'
import { fixturesRoot } from '../lib/paths.js'

test('VarInt round trip and limits', () => {
  for (const v of [0, 1, 127, 128, 255, 2097151, 2147483647, -1, -2147483648]) {
    const b = encodeVarInt(v)
    assert.equal(readVarInt(b).value, v)
    assert.ok(b.length <= 5)
  }
  assert.equal(readVarInt(Buffer.from([0x80])), null)
  assert.throws(() => readVarInt(Buffer.from([0x80, 0x80, 0x80, 0x80, 0x80, 0x01])))
})

test('framing splits, and reports a truncated tail with the frames before it', () => {
  const s = Buffer.concat([framePacket(1, Buffer.from([1, 2])), framePacket(0x26, Buffer.alloc(300))])
  const f = splitFrames(s)
  assert.deepEqual(f.map(x => x.id), [1, 0x26])
  const cut = scanFrames(s.subarray(0, s.length - 1))
  assert.equal(cut.frames.length, 1)
  assert.match(cut.error, /says 301 bytes but only 300 remain/)
  assert.throws(() => splitFrames(s.subarray(0, s.length - 1)))
})

test('versions resolve protocol numbers and game versions', () => {
  assert.equal(toProtocol('1.8.9'), 47)
  assert.equal(toProtocol(779), 779)
  assert.equal(toProtocol('26.4.1'), 779)
  assert.equal(gameVersionOf(773), '1.21.10')
  assert.equal(PROTOCOLS.length, 52)
  assert.throws(() => toProtocol(999))
  assert.equal(loadVersion(47).dataName, '1.8.8')
  assert.equal(loadVersion(108).dataName, '1.9.1-pre2')
})

test('validate accepts a good packet and fails trailing bytes, short bodies and unknown IDs', () => {
  const v = loadVersion(47)
  const id = packetTable(v, 'play', 'toClient').byName.get('keep_alive')
  const good = serializePacket(v, 'play', 'toClient', 'keep_alive', { keepAliveId: 5 })
  const stream = Buffer.concat([
    frame(good),
    frame(Buffer.concat([good, Buffer.from([0])])),
    frame(Buffer.from([id])),
    framePacket(0x7f, Buffer.alloc(0))
  ])
  const r = validateStream(stream, { version: 47, state: 'play', bound: 'clientbound' })
  assert.equal(r.total, 4)
  assert.deepEqual(r.packets.map(p => p.ok), [true, false, false, false])
  assert.equal(r.packets[1].parsed, true)
  assert.equal(r.packets[1].consumed, false)
  assert.match(r.packets[1].error, /trailing/)
  assert.match(r.packets[3].error, /no packet with ID 0x7f/)
  assert.equal(r.ok, false)
})

test('synthesized packets are deterministic and parse back, for every packet of a few versions', () => {
  for (const p of [47, 340, 754, 769, 775]) {
    const v = loadVersion(p)
    for (const [st, d] of [['play', 'toClient'], ['play', 'toServer'], ['login', 'toClient']]) {
      const a = synthAll(v, st, d, 7)
      assert.equal(a.failures.length, 0, `${p} ${st} ${d}: ${JSON.stringify(a.failures)}`)
      const b = synthAll(v, st, d, 7)
      assert.deepEqual(Buffer.concat(a.packets.map(x => x.payload)), Buffer.concat(b.packets.map(x => x.payload)))
      const stream = Buffer.concat(a.packets.map(x => frame(x.payload)))
      const r = validateStream(stream, { version: p, state: st, bound: d === 'toClient' ? 'clientbound' : 'serverbound' })
      assert.equal(r.failed, 0)
    }
  }
  const one = synthPacket(loadVersion(775), 'play', 'toClient', 'map_chunk', 1)
  const two = synthPacket(loadVersion(775), 'play', 'toClient', 'map_chunk', 2)
  assert.ok(one.payload && two.payload)
})

test('ports: stable per task, never 25565, and a taken port is named', async () => {
  assert.equal(slotFor('steps/s047-107'), slotFor('steps/s047-107'))
  assert.equal(portsFor(3).base, BASE + 3 * SIZE)
  for (let s = 0; s < SLOTS; s++) assert.ok(!portsFor(s).all.includes(25565))
  assert.ok(BASE + SLOTS * SIZE <= 49152)
  const { base } = portsFor('harness-unit-test')
  const srv = net.createServer()
  await new Promise(resolve => srv.listen(base, '127.0.0.1', resolve))
  try {
    await assert.rejects(assertFree([base]), (e) => e instanceof PortInUseError && e.message.includes(String(base)))
  } finally {
    await new Promise(resolve => srv.close(resolve))
  }
})

test('session records convert to per-state streams', () => {
  const rec = (st, payload) => { const h = Buffer.alloc(5); h[0] = st; h.writeUInt32BE(payload.length, 1); return Buffer.concat([h, payload]) }
  const buf = Buffer.concat([rec(255, Buffer.from('step login')), rec(2, Buffer.from([2, 9])), rec(4, Buffer.from([0x2c, 1])), rec(4, Buffer.from([0x2c, 2]))])
  const parsed = parseSessionRecord(buf)
  assert.deepEqual(parsed.map(e => e.state ?? e.mark), ['step login', 'login', 'play', 'play'])
  const names = { login: { clientbound: ['a', 'b', 'login_finished'] }, play: { clientbound: Object.assign([], { 0x2c: 'level_chunk_with_light' }) } }
  const { streams, manifest } = convertRecord(buf, { names, maxChunks: 1 })
  assert.equal(splitFrames(streams.play).length, 1)
  assert.equal(manifest.droppedChunks, 1)
  assert.equal(manifest.packets[0].name, 'login_finished')
})

test('the committed 26.4.1 capture frames cleanly and matches its manifest', () => {
  const dir = path.join(fixturesRoot(), '779', 'capture')
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'capture.json'), 'utf8'))
  for (const st of ['login', 'configuration', 'play']) {
    const frames = splitFrames(fs.readFileSync(path.join(dir, `${st}-clientbound.bin`)))
    const listed = manifest.packets.filter(p => p.state === st)
    assert.equal(frames.length, listed.length, st)
    assert.deepEqual(frames.map(f => f.id), listed.map(p => p.id))
  }
  assert.ok(manifest.counts['play/level_chunk_with_light'] > 0)
  assert.ok(manifest.counts['play/add_entity'] > 0)
  assert.ok(manifest.counts['configuration/registry_data'] > 0)
})

test('synthesized fixtures put state-changing packets last', () => {
  const { stream, manifest } = buildFixture({ version: 774, state: 'play', bound: 'clientbound', source: 'synth', perPacket: 2 })
  const names = manifest.packets.map(p => p.name)
  assert.deepEqual(names.slice(-2), ['start_configuration', 'start_configuration'])
  assert.equal(names.indexOf('start_configuration'), names.length - 2)
  assert.equal(splitFrames(stream).length, names.length)
  const login = buildFixture({ version: 47, state: 'login', bound: 'clientbound', source: 'synth' })
  assert.equal(login.manifest.packets.at(-1).name, 'success')
})
