// Pixel art as SVG: a canvas of whole cells, sprites and lettering. It has no dependencies, so
// the compatibility chart can use the same lettering.
import fs from 'node:fs'

const GLYPHS = JSON.parse(fs.readFileSync(new URL('jersey15.json', import.meta.url), 'utf8'))
const key = (x, y) => (y + 512) * 8192 + x + 512
const cell = k => [k % 8192 - 512, Math.floor(k / 8192) - 512]
const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The outline of a set of cells as one path, so no seams show between neighbours at any size. */
export function outline (cells) {
  const has = cells instanceof Set ? cells : new Set(cells)
  const edges = new Map()
  const edge = (a, b) => edges.has(a) ? edges.get(a).push(b) : edges.set(a, [b])
  for (const k of [...has].sort((a, b) => a - b)) {
    const [x, y] = cell(k)
    if (!has.has(key(x, y - 1))) edge(k, key(x + 1, y))
    if (!has.has(key(x + 1, y))) edge(key(x + 1, y), key(x + 1, y + 1))
    if (!has.has(key(x, y + 1))) edge(key(x + 1, y + 1), key(x, y + 1))
    if (!has.has(key(x - 1, y))) edge(key(x, y + 1), k)
  }
  let d = ''
  while (edges.size) {
    const start = edges.keys().next().value
    const points = [cell(start)]
    let at = start
    let before
    do {
      const outs = edges.get(at)
      let i = 0
      if (outs.length > 1 && before) { // where two shapes touch at a corner, turn right to keep them apart
        const [x, y] = cell(at)
        i = Math.max(0, outs.findIndex(o => o === key(x - (y - before[1]), y + (x - before[0]))))
      }
      const [next] = outs.splice(i, 1)
      if (!outs.length) edges.delete(at)
      before = cell(at)
      at = next
      points.push(cell(at))
    } while (at !== start)
    points.pop()
    const corners = points.filter(([x, y], i) => {
      const [a, b] = points.at(i - 1)
      const [c, e] = points[(i + 1) % points.length]
      return !(a === x && x === c) && !(b === y && y === e)
    })
    let [x, y] = corners[0]
    d += `M${x} ${y}`
    for (const [a, b] of corners.slice(1)) {
      d += a === x ? `v${b - y}` : `h${a - x}`
      x = a
      y = b
    }
    d += 'z'
  }
  return d
}

/** A canvas of cells. Each colour is painted over the ones before it, which hides antialiasing. */
export class Canvas {
  constructor (width, height, background) {
    Object.assign(this, { width, height, background, cells: new Map(), order: [] })
  }

  put (x, y, color) {
    if (!color || x < 0 || y < 0 || x >= this.width || y >= this.height) return
    if (!this.order.includes(color)) this.order.push(color)
    this.cells.set(key(x, y), color)
  }

  at (x, y) { return this.cells.get(key(x, y)) }

  box (x, y, width, height, color) {
    for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) this.put(i, j, color)
  }

  /** Draws rows of characters, each a key of `palette`. A dot is empty. */
  sprite (rows, palette, x = 0, y = 0) {
    rows.forEach((row, j) => [...row].forEach((c, i) => {
      if (c === '.') return
      if (!(c in palette)) throw new Error(`No colour for ${c}`)
      this.put(x + i, y + j, palette[c])
    }))
  }

  paths () {
    const rank = new Map(this.order.map((c, i) => [c, i]))
    const used = new Set(this.cells.values())
    const under = this.background ? `<path fill="${this.background}" d="M0 0h${this.width}v${this.height}h${-this.width}z"/>` : ''
    return under + this.order.filter(c => used.has(c)).map(c => {
      const cells = [...this.cells].filter(([, v]) => rank.get(v) >= rank.get(c)).map(([k]) => k)
      return `<path fill="${c}" d="${outline(cells)}"/>`
    }).join('')
  }

  svg (scale) { return `<g transform="scale(${scale})">${this.paths()}</g>` }
}

function layout (value) {
  const cells = new Set()
  let pen = 0
  for (const c of value) {
    const glyph = GLYPHS[c]
    if (!glyph) throw new Error(`No glyph for ${c}`)
    const [advance, left, top, rows] = glyph
    rows?.split('/').forEach((row, j) => [...row].forEach((v, i) => {
      if (v === 'X') cells.add(key(pen + left + i, j - top))
    }))
    pen += advance
  }
  const xs = [...cells].map(k => cell(k)[0])
  return { cells, left: Math.min(...xs), right: Math.max(...xs) + 1 }
}

/** The visible width of `value` when one font pixel is `size` units. Capitals are 15 font pixels tall. */
export function textWidth (value, size) {
  const { left, right } = layout(value)
  return (right - left) * size
}

const outlined = new Map()
/** Lettering with its baseline at `y`. `x` is the visible left, middle or right edge. */
export function text (value, x, y, size, fill, anchor = 'start') {
  if (!outlined.has(value)) {
    const { cells, left, right } = layout(value)
    outlined.set(value, { d: outline(cells), left, right })
  }
  const { d, left, right } = outlined.get(value)
  const from = x - size * { start: left, middle: (left + right) / 2, end: right }[anchor]
  return `<g transform="translate(${+from.toFixed(2)} ${y}) scale(${size})" fill="${fill}"><title>${escape(value)}</title><path d="${d}"/></g>`
}

export const rect = (x, y, w, h, fill) => `<path fill="${fill}" d="M${x} ${y}h${w}v${h}h${-w}z"/>`
export const place = (body, x, y, scale = 1) => `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`

export function document (width, height, title, body, box = `0 0 ${width} ${height}`) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box}" role="img"><title>${escape(title)}</title>${body}</svg>\n`
}

export function mix (a, b, amount) {
  const [p, q] = [a, b].map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)))
  return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * amount).toString(16).padStart(2, '0')).join('').toUpperCase()
}
