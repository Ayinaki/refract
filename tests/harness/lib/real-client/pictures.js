// Reads and writes the PNG files the real client's pictures are, and cuts the items out of them.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { GUI_SCALE } from './client.js'
import { slotPoint } from './player.js'

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** A picture as `{ width, height, data }`, three bytes a pixel. */
export function readPng (bytes) {
  let head, palette
  const parts = []
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') head = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] }
    if (type === 'PLTE') palette = body
    if (type === 'IDAT') parts.push(body)
    at += 12 + length
  }
  const { width, height, depth, color, interlace } = head
  if (depth !== 8 || interlace) throw new Error(`a PNG of ${depth} bits a channel${interlace ? ', interlaced' : ''}`)
  const n = CHANNELS[color]
  const row = width * n
  const raw = zlib.inflateSync(Buffer.concat(parts))
  const out = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)]
    for (let x = 0; x < row; x++) {
      const left = x >= n ? out[y * row + x - n] : 0
      const up = y ? out[(y - 1) * row + x] : 0
      const corner = y && x >= n ? out[(y - 1) * row + x - n] : 0
      let guess = 0
      if (filter === 1) guess = left
      else if (filter === 2) guess = up
      else if (filter === 3) guess = (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - corner
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)]
        guess = a <= b && a <= c ? left : b <= c ? up : corner
      }
      out[y * row + x] = raw[y * (row + 1) + 1 + x] + guess
    }
  }
  const data = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) data[i * 3 + c] = color === 3 ? palette[out[i] * 3 + c] : out[i * n + (n < 3 ? 0 : c)]
  }
  return { width, height, data }
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})

export function writePng ({ width, height, data }) {
  const part = (type, body) => {
    const named = Buffer.concat([Buffer.from(type, 'latin1'), body])
    let crc = 0xFFFFFFFF
    for (const b of named) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8)
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(body.length)
    check.writeUInt32BE((crc ^ 0xFFFFFFFF) >>> 0)
    return Buffer.concat([length, named, check])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) data.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))])
}

export function blank (width, height, shade = 255) {
  return { width, height, data: Buffer.alloc(width * height * 3, shade) }
}

/** Puts `from` into `into` at (x, y), each pixel `times` as large. */
export function paste (into, from, x, y, times = 1) {
  for (let row = 0; row < from.height * times; row++) {
    for (let col = 0; col < from.width * times; col++) {
      const at = (Math.floor(row / times) * from.width + Math.floor(col / times)) * 3
      from.data.copy(into.data, ((y + row) * into.width + x + col) * 3, at, at + 3)
    }
  }
}

function cut (picture, x, y, size) {
  const out = blank(size, size)
  for (let row = 0; row < size; row++) picture.data.copy(out.data, row * size * 3, ((y + row) * picture.width + x) * 3, ((y + row) * picture.width + x + size) * 3)
  return out
}

/** Each item of a run's chest pictures: a map from its name to a picture one slot large. */
export function itemsIn (folder) {
  const report = JSON.parse(fs.readFileSync(path.join(folder, 'report.json')))
  const size = 16 * GUI_SCALE
  const items = new Map()
  for (const check of report.checks) {
    const names = /^items \d+: (.*)$/.exec(check.name)?.[1].split(', ')
    if (!names || !check.shots.length) continue
    const picture = readPng(fs.readFileSync(path.join(folder, 'shots', path.basename(check.shots[0]))))
    for (const [i, name] of names.entries()) {
      const [x, y] = slotPoint(picture, 'chest', { chest: i })
      items.set(name, cut(picture, x - size / 2, y - size / 2, size))
    }
  }
  return items
}

/** How far apart two pictures of one size are: 0 for the same, 255 for black and white. */
export function apart (a, b) {
  let sum = 0
  for (let i = 0; i < a.data.length; i++) sum += Math.abs(a.data[i] - b.data[i])
  return sum / a.data.length
}
