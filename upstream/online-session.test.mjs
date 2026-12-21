// Run with node --test upstream/online-session.test.mjs after npm ci in tests/harness.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import net from 'node:net'
import test from 'node:test'
import { frame, scanFrames } from '../tests/harness/lib/framing.js'
import { parsePacket, serializePacket } from '../tests/harness/lib/protocol.js'
import { loadVersion } from '../tests/harness/lib/versions.js'
import { legacyLogin, loginEvidence, startSession } from './online-session.mjs'

test('a lookup must match the current bot, protocol and request exactly once', async t => {
  const service = await startSession(0)
  t.after(() => service.close())
  const value = 'A'.repeat(40)
  const url = service.url + '?username=Bot&serverId=' + value
  const marker = 'hasJoined 778 Bot ' + value
  const denied = service.begin('Bot', true)
  assert.equal((await fetch(url)).status, 204)
  assert.ok(denied.matches(778, [marker]))
  assert.ok(!denied.matches(779, [marker]))
  assert.ok(!denied.matches(778, [marker, marker]))
  assert.ok(!denied.matches(778, [marker.replace('Bot', 'Other')]))
  assert.ok(!denied.matches(778, [marker.replace('A', 'B')]))
  await fetch(url)
  assert.ok(!denied.matches(778, [marker]))

  const allowed = service.begin('Bot')
  assert.equal(allowed.count(), 0)
  const profile = await (await fetch(url)).json()
  assert.equal(profile.id, allowed.uuid.replaceAll('-', ''))
  assert.notEqual(allowed.uuid, denied.uuid)
  assert.ok(allowed.matches(778, [marker]))
  for (const [target, method] of [
    [url, 'POST'], [url.replace('hasJoined', 'other'), 'GET'], [url + '&username=Bot', 'GET'],
    [url.replace('Bot', 'Other'), 'GET'], [url.slice(0, -1), 'GET']
  ]) {
    const attempt = service.begin('Bot')
    assert.equal((await fetch(target, { method })).status, 400)
    assert.ok(!attempt.matches(778, [marker]))
  }
})

test('a disconnect after login success, configuration or play is not a login refusal', () => {
  const version = loadVersion(779)
  const entry = (state, body) => {
    const header = Buffer.alloc(5)
    header[0] = state
    header.writeUInt32BE(body.length, 1)
    return Buffer.concat([header, body])
  }
  const login = (name, data) => entry(2, serializePacket(version, 'login', 'toClient', name, data))
  const uuid = '12345678-1234-4234-8234-123456789abc'
  const success = login('success', { username: 'Bot', uuid, sessionId: uuid, properties: [], options: 0 })
  const disconnect = login('disconnect', { reason: '{"translate":"multiplayer.disconnect.unverified_username"}' })
  assert.equal(loginEvidence(779, success).profile.uuid, uuid)
  assert.ok(loginEvidence(779, disconnect).disconnected)
  for (const prior of [success, entry(3, Buffer.of(0)), entry(4, Buffer.of(0)), disconnect]) {
    assert.ok(!loginEvidence(779, Buffer.concat([prior, disconnect])).disconnected)
  }
  assert.throws(() => loginEvidence(779, null), /missing session bot record/)
})

test('the rejection probes send real 776 and 777 handshakes and login starts', async t => {
  const seen = []
  const server = net.createServer(socket => {
    let bytes = Buffer.alloc(0)
    socket.on('data', function read (data) {
      bytes = Buffer.concat([bytes, data])
      const frames = scanFrames(bytes).frames
      if (frames.length < 2) return
      socket.off('data', read)
      seen.push(frames)
      socket.end(frame(serializePacket(loadVersion(776), 'login', 'toClient', 'disconnect', { reason: '"stop"' })))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  for (const protocol of [776, 777]) {
    const username = 'Probe' + protocol
    const result = await legacyLogin(server.address().port, protocol, username)
    assert.equal(result.kicked, '"stop"')
    const [handshake, start] = seen.shift()
    const version = loadVersion(protocol)
    const hello = parsePacket(version, 'handshaking', 'toServer', handshake.payload)
    const login = parsePacket(version, 'login', 'toServer', start.payload)
    assert.ok(hello.consumed && login.consumed)
    assert.equal(hello.data.protocolVersion, protocol)
    assert.equal(hello.data.nextState, 2)
    assert.equal(login.name, 'login_start')
    assert.equal(login.data.username, username)
  }
})
