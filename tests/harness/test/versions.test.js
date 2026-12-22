import test from 'node:test'
import assert from 'node:assert/strict'
import { loadVersion } from '../lib/versions.js'
import { parsePacket, serializePacket } from '../lib/protocol.js'

test('an explosion pushes the player of 1.21.3 by three doubles, as in 1.21.4', () => {
  const push = { x: 0.1, y: 1.2, z: -0.3 }
  const boom = { x: 0, y: 1e7, z: 0, playerKnockback: push, explosionParticle: { type: 'explosion' }, sound: { soundId: 1 } }
  const sizes = [768, 769].map(protocol => {
    const version = loadVersion(protocol)
    const bytes = serializePacket(version, 'play', 'toClient', 'explosion', boom)
    assert.deepEqual(parsePacket(version, 'play', 'toClient', bytes).data.playerKnockback, push)
    return bytes.length
  })
  assert.equal(sizes[0], sizes[1])
})
