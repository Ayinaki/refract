// How the newest client draws each block state: which models, turned which way, and what shape that is.
import { inflateSync } from 'node:zlib'
import { resolve } from './files.js'

const pairsOf = key => key ? key.split(',').map(p => p.split('=')) : []
const holds = (props, when) => Object.entries(when).every(([key, wanted]) => String(wanted).split('|').includes(props[key]))

function applies (props, when) {
  if (!when) return true
  if (when.OR) return when.OR.some(w => applies(props, w))
  if (when.AND) return when.AND.every(w => applies(props, w))
  return holds(props, when)
}

/**
 * What draws the state with `props` in `definition`, a blockstates file: a list of parts, each one
 * model ({ model, x, y, uvlock }) or several to pick from by chance.
 */
export function partsOf (definition, props) {
  if (definition.multipart) return definition.multipart.filter(p => applies(props, p.when)).map(p => p.apply)
  const found = Object.entries(definition.variants).find(([key]) => pairsOf(key).every(([k, v]) => props[k] === v))
  return found ? [found[1]] : []
}

/** The first model of each part. */
export const mainParts = parts => parts.map(p => [p].flat()[0])

// Whether a picture has see-through spots. It reads the pictures Mojang makes: up to 8 bits a channel,
// not interlaced.
const seen = new Map()
export function clear (jar, name) {
  if (!seen.has(name)) seen.set(name, jar.has(`textures/${name}.png`) ? hasHoles(jar.read(`textures/${name}.png`)) : true)
  return seen.get(name)
}

export function hasHoles (png) {
  const [width, height, depth, kind] = [png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]
  let trns = null
  const data = []
  for (let at = 8; at < png.length;) {
    const [length, type] = [png.readUInt32BE(at), png.toString('latin1', at + 4, at + 8)]
    const body = png.subarray(at + 8, at + 8 + length)
    if (type === 'tRNS') trns = body
    if (type === 'IDAT') data.push(body)
    at += length + 12
  }
  if (kind < 4 && !trns) return false
  const channels = [1, 0, 3, 1, 2, 0, 4][kind]
  const row = Math.ceil(width * channels * depth / 8)
  const step = Math.max(1, channels * depth >> 3)
  const bytes = inflateSync(Buffer.concat(data))
  let last = Buffer.alloc(row)
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1)
    const line = Buffer.from(bytes.subarray(from + 1, from + 1 + row))
    for (let i = 0; i < row; i++) {
      const [a, b, c] = [i >= step ? line[i - step] : 0, last[i], i >= step ? last[i - step] : 0]
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      line[i] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][bytes[from]]
    }
    for (let x = 0; x < width; x++) {
      if (kind >= 4) {
        if (line[x * channels + channels - 1] < 255) return true
      } else if (kind === 3) {
        const index = line[x * depth >> 3] >> (8 - depth - (x * depth & 7)) & ((1 << depth) - 1)
        if ((trns[index] ?? 255) < 255) return true
      } else {
        // One color or gray that counts as nothing.
        const wanted = Array.from({ length: channels }, (_, i) => trns.readUInt16BE(i * 2))
        const at = channels === 3 ? [0, 1, 2].map(i => line[x * 3 + i]) : [line[x * depth >> 3] >> (8 - depth - (x * depth & 7)) & ((1 << depth) - 1)]
        if (wanted.every((n, i) => n === at[i])) return true
      }
    }
    last = line
  }
  return false
}

const texture = (textures, name) => {
  for (let i = 0; name?.startsWith('#') && i < 10; i++) name = textures[name.slice(1)]
  return name
}

const SIDES = ['down', 'up', 'north', 'south', 'west', 'east']
const full = e => e.from.every(n => n === 0) && e.to.every(n => n === 16) && !e.rotation && SIDES.every(s => e.faces[s])

/** The shape of a look, and what it is colored by: { shape, tinted, box, textures }. */
export function shapeOf (jar, parts) {
  const models = mainParts(parts).map(p => ({ ...p, ...resolve(jar, p.model) }))
  const elements = models.flatMap(m => (m.elements ?? []).map(e => ({ ...e, textures: m.textures })))
  if (!elements.length) return { shape: 'none' }
  const faces = elements.flatMap(e => Object.values(e.faces).map(f => ({ ...f, texture: texture(e.textures, f.texture) })))
  const tinted = faces.some(f => f.tintindex !== undefined)
  const whole = elements.find(full)
  const box = [0, 1, 2].map(i => [Math.min(...elements.map(e => Math.min(e.from[i], e.to[i]))), Math.max(...elements.map(e => Math.max(e.from[i], e.to[i])))])
  const names = [...new Set(faces.map(f => f.texture))]
  if (whole) {
    const holes = Object.values(whole.faces).some(f => clear(jar, texture(whole.textures, f.texture)))
    return { shape: holes ? 'clear cube' : 'cube', tinted, box, names }
  }
  const flat = elements.every(e => [0, 1, 2].some(i => e.from[i] === e.to[i]))
  return { shape: flat ? 'planes' : 'boxes', tinted, box, names }
}
