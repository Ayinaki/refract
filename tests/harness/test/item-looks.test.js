import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { apart, blank, itemsIn, paste, readPng, writePng } from '../lib/real-client/pictures.js'
import { slotPoint } from '../lib/real-client/player.js'

/** A picture where every pixel is its own. */
function noise (width, height) {
  const out = blank(width, height)
  for (let i = 0; i < out.data.length; i++) out.data[i] = (i * 37 + (i >> 3) * 11) & 255
  return out
}

test('a picture reads back as it was written', () => {
  const picture = noise(7, 5)
  assert.deepEqual(readPng(writePng(picture)), picture)
})

test('every way a PNG can store a row is read', () => {
  const picture = noise(6, 5)
  const row = 18
  const at = (x, y) => x < 0 || y < 0 ? 0 : picture.data[y * row + x]
  const raw = Buffer.alloc((row + 1) * 5)
  for (let y = 0; y < 5; y++) {
    raw[y * (row + 1)] = y
    for (let x = 0; x < row; x++) {
      const [left, up, corner] = [at(x - 3, y), at(x, y - 1), at(x - 3, y - 1)]
      const near = [left, up, corner].sort((a, b) => Math.abs(left + up - corner - a) - Math.abs(left + up - corner - b))[0]
      raw[y * (row + 1) + 1 + x] = at(x, y) - [0, left, up, (left + up) >> 1, near][y]
    }
  }
  const bytes = writePng(picture)
  const body = zlib.deflateSync(raw)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  const from = bytes.indexOf('IDAT') - 4
  // The reader does not look at the checksums.
  const stored = Buffer.concat([bytes.subarray(0, from), length, Buffer.from('IDAT'), body, Buffer.alloc(4), bytes.subarray(bytes.indexOf('IEND') - 4)])
  assert.deepEqual(readPng(stored), picture)
})

test('each item is cut out of the slot it lies in', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-looks-'))
  try {
    fs.mkdirSync(path.join(folder, 'shots'))
    const picture = blank(1280, 720)
    const looks = [noise(32, 32), blank(32, 32, 9), blank(32, 32, 200)]
    for (const [i, look] of looks.entries()) {
      const [x, y] = slotPoint(picture, 'chest', { chest: i })
      paste(picture, look, x - 16, y - 16)
    }
    fs.writeFileSync(path.join(folder, 'shots', '01-items-1.png'), writePng(picture))
    fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify({ checks: [{ name: 'pack: yes', ok: true }, { name: 'items 1: mace, tuff, resin_clump', shots: ['01-items-1.png'] }] }))
    const items = itemsIn(folder)
    assert.deepEqual([...items.keys()], ['mace', 'tuff', 'resin_clump'])
    for (const [i, look] of [...items.values()].entries()) assert.deepEqual(look, looks[i])
    assert.equal(apart(items.get('tuff'), items.get('tuff')), 0)
    assert.equal(apart(items.get('tuff'), items.get('resin_clump')), 191)
  } finally {
    fs.rmSync(folder, { recursive: true })
  }
})
