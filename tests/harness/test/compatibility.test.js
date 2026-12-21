import assert from 'node:assert/strict'
import test from 'node:test'
import { chart, directClients, directResult, directResults, families, minimum, refresh, summary } from '../lib/compatibility.js'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'

test('one column per release family, including distinct 26.4 and native 26.4.1', () => {
  const groups = families()
  assert.deepEqual(groups.slice(0, 2), [['26.4.1', [779]], ['26.4', [778]]])
  assert.deepEqual(groups.flatMap(([, ids]) => ids).sort((a, b) => a - b), PROTOCOLS)
  const svg = chart({})
  assert.equal(svg.match(/>Client version</g).length, 1)
  assert.equal(svg.match(/>Offline join</g).length, 1)
  assert.ok(svg.indexOf('>26.4.1<') < svg.indexOf('>1.8<'))
})

test('a failed or missing patch cannot mark the whole family green', () => {
  const ids = [573, 575, 578]
  const data = { 573: { join: true }, 578: { join: true } }
  assert.equal(summary(data, ids, 'join'), '2/3')
  data[575] = { join: false }
  assert.equal(summary(data, ids, 'join'), '2/3')
  assert.equal(summary(data, [575], 'join'), 'failed')
  data[575].join = true
  assert.equal(summary(data, ids, 'join'), 'pass')
  assert.equal(summary(data, ids, 'play'), 'pending')
  assert.equal(summary(data, [779], 'online'), 'pending')
})

test('joining alone never certifies gameplay', () => {
  const report = { protocol: 573, announced: 573, ok: true, leftCleanly: true, stages: ['login:pass', 'spawn:pass', 'chunks:pass'] }
  assert.deepEqual(directResult(report), { join: true, play: false })
  assert.throws(() => directResult({ ...report, announced: 477 }), /matching handshake/)
  assert.throws(() => directResult({ ...report, announced: undefined }), /matching handshake/)
  const rest = 'move chat blocks inventory entities container weather sign tablist damage death dimension explore stay leave'
  report.stages.push(...rest.split(' ').map(name => name + ':pass'))
  assert.deepEqual(directResult(report), { join: true, play: true })
  assert.equal(directResult({ ...report, leftCleanly: false }).play, false)
  assert.equal(directResult({ ...report, ok: false }).play, false)
  assert.throws(() => directResults([report], 'explicit-grant'), /default one-file/)
  assert.equal(directResults([report], 'drop-in')[573].play, true)
  const failed = { ...report, ok: false, stages: [] }
  assert.deepEqual(directResults([failed, report])[573], { join: false, play: false })
})

test('the README chart and release table match recorded results', () => refresh({}, true))

test('the direct matrix covers every enabled protocol including native', () => {
  const protocols = directClients().map(toProtocol)
  assert.deepEqual(protocols, PROTOCOLS.filter(id => id >= minimum).reverse())
  assert.deepEqual(protocols.slice(0, 5), [779, 778, 777, 776, 775])
  assert.equal(minimum, 47)
  assert.deepEqual(protocols.slice(-14), [404, 401, 393, 340, 338, 335, 316, 315, 210, 110, 109, 108, 107, 47])
  assert.equal(new Set(protocols).size, protocols.length)
  assert.deepEqual(protocols.filter(id => id >= 477 && id <= 498), [498, 490, 485, 480, 477])
})
