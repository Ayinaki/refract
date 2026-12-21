import test from 'node:test'
import assert from 'node:assert/strict'
import { STAGES } from '../lib/bot.js'
import { runModernBot } from '../lib/modern-bot.js'
import { ModernClient, checkedPacket, decodeFrame, encodeFrame } from '../lib/modern-wire.js'
import { World, decodeColumn } from '../lib/modern-world.js'
import { encodeVarInt, frame, readVarInt } from '../lib/framing.js'
import { serializePacket } from '../lib/protocol.js'
import { loadVersion } from '../lib/versions.js'

function body (packet) {
  const length = readVarInt(packet)
  assert.equal(length.value + length.size, packet.length)
  return packet.subarray(length.size)
}

test('all four wire handshakes and the two compression transition points', async t => {
  for (const protocol of [776, 777, 778, 779]) {
    const version = loadVersion(protocol, { prefer: 'supplement' })
    const report = { client: {}, server: { host: 'localhost', port: 31530 }, username: 'RefractBot' }
    const client = new ModernClient(version, report, null, () => {})
    // Capture bytes at the socket without opening a port or patching any other client.
    const outgoing = []
    t.mock.method(client.socket, 'connect', () => {})
    t.mock.method(client.socket, 'write', bytes => outgoing.push(bytes))
    try {
      client.connect()
      const handshake = body(outgoing[0])
      assert.equal(handshake[0], 0)
      assert.equal(readVarInt(handshake, 1).value, protocol)
      assert.equal(report.client.announced, protocol)
      const deferred = protocol >= 778
      const packet = (name, params) => serializePacket(version, 'login', 'toClient', name, params)
      const compression = packet(deferred ? 'setup_compression' : 'compress', { threshold: 8 })
      const uuid = 'b9c83ab9-5397-4cc9-b354-efce40a0113b'
      const success = packet('success', { username: report.username, properties: [], uuid, sessionId: uuid, options: 2 })
      const stream = Buffer.concat([frame(compression), encodeFrame(success, deferred ? -1 : 8)])
      // The first frame is fragmented. Its tail and the next frame arrive in one read.
      client.read(stream.subarray(0, 1))
      client.read(stream.subarray(1))
      assert.equal(client.threshold, 8)
      const ack = decodeFrame(body(outgoing[2]), deferred ? -1 : 8)
      assert.equal(checkedPacket(version, 'login', 'toServer', ack).name, 'login_acknowledged')
      const settings = decodeFrame(body(outgoing[3]), 8)
      assert.equal(checkedPacket(version, 'configuration', 'toServer', settings).name, 'settings')
      assert.throws(() => checkedPacket(version, 'login', 'toClient', Buffer.concat([success, Buffer.of(0)])), /trailing bytes/)
    } finally {
      client.socket.destroy()
      await client.closed
    }
  }
})

test('truncated and malformed compression framing cannot certify a packet', () => {
  const compressed = body(encodeFrame(Buffer.alloc(200), 128))
  assert.throws(() => decodeFrame(compressed, 256), /below threshold/)
  assert.throws(() => decodeFrame(Buffer.of(128), 0), /uncompressed length/)
  assert.throws(() => decodeFrame(Buffer.concat([encodeVarInt(201), compressed.subarray(2)]), 128), /inflated length/)
})

test('modern columns use the correct biome resolution and signed world coordinates', () => {
  for (const protocol of [776, 777, 778, 779]) {
    const world = new World(loadVersion(protocol, { prefer: 'supplement' }))
    world.minY = -64
    world.height = 32
    const dirt = world.blocks.indexOf('dirt')
    const states = Buffer.alloc(2048)
    states.writeBigUInt64BE(1n << 60n, states.length - 8)
    const biomes = Buffer.alloc(protocol < 778 ? 8 : 512)
    biomes.writeBigUInt64BE(1n << 63n, biomes.length - 8)
    const bytes = Buffer.concat([
      Buffer.of(0, 1, 0, 0, 4, 2, 0), encodeVarInt(dirt), states,
      Buffer.of(1, 2, 0, 1), biomes,
      Buffer.of(0, 0, 0, 0, 0, 0, 0, 0)
    ])
    world.observe('map_chunk', { x: -1, z: -1, chunkData: bytes })
    const p = { x: -1, y: -49, z: -1 }
    const column = world.columns.get('-1,-1')
    assert.equal(column.biome(-1, 15, -1), 1)
    assert.equal(column.biome(-4, 12, -4), protocol < 778 ? 1 : 0)
    assert.equal(column.biome(-5, 15, -1), 0)
    assert.equal(column.biome(-1, 16, -1), 0)
    assert.equal(world.block(p), 'dirt')
    assert.equal(world.block({ ...p, x: -2 }), 'air')
    world.observe('block_change', { location: p, type: 0 })
    assert.equal(world.block(p), 'air')
    world.observe('unload_chunk', { chunkX: -1, chunkZ: -1 })
    assert.equal(world.block(p), undefined)
    assert.throws(() => decodeColumn(bytes.subarray(0, -1), protocol, 32))
    assert.throws(() => decodeColumn(bytes, protocol, 16), /extra chunk bytes/)
  }
})

test('a direct palette is big endian and only blocks from the current dimension survive', () => {
  const world = new World(loadVersion(779, { prefer: 'supplement' }))
  const geometry = { min_y: { value: 0 }, height: { value: 16 } }
  world.observe('registry_data', { id: 'minecraft:dimension_type', entries: [{ value: { value: geometry } }] })
  world.observe('login', { worldState: { dimension: 0, name: 'minecraft:overworld' } })
  const packed = Buffer.alloc(8192)
  packed.writeUInt16BE(world.blocks.indexOf('obsidian'), 6)
  const chunkData = Buffer.concat([Buffer.of(0, 1, 0, 0, 16), packed, Buffer.of(0, 0)])
  world.observe('map_chunk', { x: 0, z: 0, chunkData })
  const point = { x: 0, y: 0, z: 0 }
  assert.equal(world.block(point), 'obsidian')
  world.observe('multi_block_change', { chunkCoordinates: point, records: [world.blocks.indexOf('stone') << 12] })
  assert.equal(world.block(point), 'stone')
  world.observe('respawn', { worldState: { dimension: 0, name: 'minecraft:the_end' } })
  assert.equal(world.block(point), undefined)
  assert.equal(world.changes.size, 0)
  assert.equal(world.columns.size, 0)
})

test('a final batch after client quit is decoded without writing another acknowledgement', async t => {
  const seen = []
  const client = new ModernClient(loadVersion(779), {}, null, name => seen.push(name))
  const write = t.mock.method(client.socket, 'write', () => true)
  client.state = 'play'
  try {
    client.receive('chunk_batch_finished', { batchSize: 4 })
    assert.equal(write.mock.callCount(), 1)
    client.leaving = true
    client.socket.end()
    client.receive('chunk_batch_finished', { batchSize: 1 })
    assert.deepEqual(seen, ['chunk_batch_finished', 'chunk_batch_finished'])
    assert.equal(write.mock.callCount(), 1)
    assert.throws(() => client.receive('kick_disconnect', { reason: 'late' }), /kicked/)
  } finally {
    client.socket.destroy()
    await client.closed
  }
})

test('a malformed login fails the entire session and leaves all 18 results visible', async t => {
  t.mock.method(ModernClient.prototype, 'connect', function () {
    this.state = 'login'
    this.socket.emit('data', frame(Buffer.of(0x7f)))
  })
  const report = await runModernBot({ version: 779, console: () => {} })
  assert.equal(report.ok, false)
  assert.equal(report.parseErrors.length, 1)
  assert.deepEqual(report.stages.map(s => s.name), STAGES)
  assert.equal(report.stages.length, 18)
  assert.ok(report.stages.every(s => !s.ok))
  assert.match(report.stages[0].error, /no packet with ID/)
  assert.ok(report.stages.slice(1).every(s => s.error.includes('earlier stage failed')))
})
