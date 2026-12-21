import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import minecraftData from 'minecraft-data'
import { entityName, runBot, signBlock } from '../lib/bot.js'
import { readVarInt, scanFrames } from '../lib/framing.js'
import { clientLibrary } from '../lib/versions.js'

test('legacy sign and entity names match the client registry', () => {
  for (const protocol of [47, 107, 108, 109, 110, 210, 315, 316, 335, 338, 340, 393, 401, 404, 477, 485]) {
    const data = minecraftData(clientLibrary(protocol).version)
    assert.ok(data.blocksByName[signBlock(protocol)], String(protocol))
    const names = data.entitiesArray.map(e => entityName(e.name))
    for (const target of ['cow', 'sheep', 'armor_stand', 'item']) assert.ok(names.includes(target), protocol + ' ' + target)
  }
  assert.notEqual(entityName('item_frame'), 'item')
  assert.equal(clientLibrary(108).version, '1.9.1-pre2')
})

// Stop after the handshake. This checks the real bot's outgoing wire bytes,
// without treating the loopback listener as a successful Minecraft session.
test('the gameplay bot really announces the selected protocol', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-wire-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const seen = []
  const server = net.createServer(socket => {
    let bytes = Buffer.alloc(0)
    function read (data) {
      bytes = Buffer.concat([bytes, data])
      const [hello] = scanFrames(bytes).frames
      if (!hello) return
      socket.off('data', read)
      seen.push([hello.id, readVarInt(hello.payload, hello.idSize)?.value])
      socket.end()
    }
    socket.on('data', read)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  for (const version of [47, 108, 485]) {
    const trace = path.join(dir, version + '.log')
    const report = await runBot({ port: server.address().port, version, stages: ['login'], timeoutMs: 3000, trace })
    assert.deepEqual(seen.shift(), [0, version])
    assert.equal(report.client.announced, version)
    assert.equal(report.ok, false)
  }
})
