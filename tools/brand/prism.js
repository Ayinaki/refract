// The Refract mark: white light enters a glass prism and leaves as four bands, one per client
// version. Bands differ in lightness only, from the oldest version (lightest) to the newest.
import { Canvas, mix } from './pixel.js'

export const WHITE = '#FFFFFF'
export const INK = '#10171A'
export const BANDS = ['#E4F3F7', '#A6CFDB', '#649FB1', '#386D80']
export const GLASS = { light: '#5E8B9A', mid: '#2F505C', dark: '#213A44' }
export const PANEL = '#1A262B'

const lerp = (a, b, t) => a + (b - a) * t
const round = v => { // halves go to the even row, so both edges of a band step together
  const f = Math.floor(v)
  return v - f === 0.5 ? f + f % 2 : Math.round(v)
}

/** Bands side by side, `from.size` rows each at `from.x` and `to.size` rows each from `to.x` on. */
function fan (canvas, bands, from, to, end, only, tint = c => c) {
  const n = bands.length
  for (let x = from.x; x < end; x++) {
    const t = Math.min(1, (x - from.x) / (to.x - from.x))
    const size = lerp(from.size, to.size, t)
    const y = lerp(from.y, to.y, t)
    bands.forEach((c, j) => {
      for (let r = round(y + (j - n / 2) * size); r < round(y + (j + 1 - n / 2) * size); r++) {
        if (!only || only(x, r)) canvas.put(x, r, tint(c))
      }
    })
  }
}

/** The middle of band `j` at column `x`, for something that travels along it. */
export function bandCenter ({ cx, beam, exit, split = cx - 3 }, j, x) {
  const t = Math.max(0, Math.min(1, (x - split) / (exit.x - split)))
  const from = beam.y + beam.size / 2
  return lerp(from, exit.y, t) + (j + 0.5 - BANDS.length / 2) * lerp(x < split ? 0 : beam.size / BANDS.length, exit.size, t)
}

/**
 * `top` and `rows` place the prism around the column `cx`. `beam` is the white light and `exit`
 * where the fan becomes level. `light` and `reach` cut the beam and the fan short for animation.
 */
export function prism (canvas, { cx, top, rows, beam, exit, edge = 2, split = cx - 3, bands = BANDS, rim = BANDS[0], white = WHITE, light = cx, reach = canvas.width, shown = rows }) {
  const half = y => Math.floor((y - top) / 2) + 1
  const solid = (x, y) => y >= top && y < top + rows && x >= cx - half(y) && x < cx + half(y)
  const inner = (x, y) => solid(x, y) && solid(x + 1, y) && solid(x - 1, y) && solid(x, y + 1) && solid(x, y - 1)
  const visible = y => y >= top + rows - shown
  const from = { x: split, y: beam.y + beam.size / 2, size: beam.size / bands.length }
  if (white) canvas.box(0, beam.y, Math.min(cx, light), beam.size, white)
  fan(canvas, bands, from, exit, reach)

  const across = []
  for (let y = top; y < top + rows; y++) {
    if (!visible(y)) continue
    for (let x = cx - half(y); x < cx + half(y); x++) {
      if (inner(x, y)) continue
      // Where the edge crosses a pale band it turns darker, so the prism keeps its outline.
      if (x > split && bands.slice(0, 2).includes(canvas.at(x, y))) across.push([x, y])
      canvas.put(x, y, rim)
    }
  }
  for (const [x, y] of across) canvas.put(x, y, GLASS.light)
  for (let y = top; y < top + rows; y++) {
    if (!visible(y)) continue
    for (let x = cx - half(y); x < cx + half(y); x++) {
      if (!inner(x, y)) continue
      const left = x - cx + half(y)
      const right = cx + half(y) - 1 - x
      canvas.put(x, y, left <= edge && left <= right ? GLASS.light : right <= edge || y >= top + rows - edge - 1 ? GLASS.dark : GLASS.mid)
      if (white && x < Math.min(split, light) && y >= beam.y && y < beam.y + beam.size) canvas.put(x, y, mix(WHITE, GLASS.light, 0.2))
    }
  }
  fan(canvas, bands, from, exit, reach, (x, y) => inner(x, y) && visible(y), c => mix(c, WHITE, 0.3))
  for (let i = Math.floor(rows / 4); i < Math.floor(rows / 2) - 1; i++) {
    if (visible(top + i)) canvas.put(cx - Math.floor(i / 2) + edge, top + i, WHITE)
  }
}

/** The mark on a 32 x 32 grid. `on` is the background it is meant for. */
export function mark (canvas, on = 'dark', at = { x: 0, y: 0 }) {
  const { x, y } = at
  prism(canvas, {
    cx: x + 14,
    top: y + 3,
    rows: 26,
    beam: { y: y + 18, size: 3 },
    exit: { x: x + 29, y: y + 15, size: 4 },
    split: x + 12,
    ...on === 'light' && { rim: INK, white: BANDS[1], bands: [...BANDS.slice(1), mix(BANDS[3], INK, 0.4)] }
  })
}

// The 16 px icon is drawn separately, so its sides stay straight and nothing blurs.
export const SMALL = [
  '................',
  '.......oo.......',
  '.......oo.......',
  '......oggo......',
  '......oggo....aa',
  '.....oggggo.aaaa',
  '.....oggggoabbbb',
  '....oggggggobbbb',
  'wwwwwwwgggggcccc',
  'wwwwwwwgggggcccc',
  '...oggggggggoccc',
  '...oggggggggoddd',
  '..oggggggggggodd',
  '..oggggggggggo.d',
  '..oooooooooooo..',
  '................'
]
export const SMALL_COLORS = { o: BANDS[0], g: GLASS.mid, a: BANDS[0], b: BANDS[1], c: BANDS[2], d: BANDS[3], w: WHITE }

const LETTERS = {
  R: ['XXXXXXX.', 'XXXXXXXX', 'XXX..XXX', 'XXX..XXX', 'XXX..XXX', 'XXXXXXXX', 'XXXXXXX.', 'XXXXXXX.', 'XXX.XXXX', 'XXX..XXX', 'XXX..XXX'],
  e: ['.XXXXXX.', 'XXXXXXXX', 'XXX..XXX', 'XXXXXXXX', 'XXXXXXXX', 'XXX.....', 'XXXXXXXX', '.XXXXXX.'],
  f: ['..XXXX', '.XXXXX', '.XXX..', 'XXXXXX', 'XXXXXX', '.XXX..', '.XXX..', '.XXX..', '.XXX..', '.XXX..', '.XXX..'],
  r: ['XXX.XX', 'XXXXXX', 'XXXXXX', 'XXX...', 'XXX...', 'XXX...', 'XXX...', 'XXX...'],
  a: ['.XXXXXX.', '.XXXXXXX', '.....XXX', '.XXXXXXX', 'XXXXXXXX', 'XXX..XXX', 'XXXXXXXX', '.XXXXXXX'],
  c: ['.XXXXXX', 'XXXXXXX', 'XXX....', 'XXX....', 'XXX....', 'XXX....', 'XXXXXXX', '.XXXXXX'],
  t: ['.XXX..', '.XXX..', 'XXXXXX', 'XXXXXX', '.XXX..', '.XXX..', '.XXX..', '.XXX..', '.XXXXX', '..XXXX']
}
export const WORD = { width: 55, height: 12 }

/** The hand-drawn wordmark, 11 rows tall with a one-row lower edge. `drop` moves single letters up. */
export function wordmark (canvas, x, y, face = WHITE, drop = () => 0) {
  const spots = []
  ;[...'Refract'].forEach((letter, n) => {
    const rows = LETTERS[letter]
    const lift = drop(n)
    if (lift !== null) {
      rows.forEach((row, j) => [...row].forEach((c, i) => c === 'X' && spots.push([x + i, y + 11 - rows.length + j - lift])))
    }
    x += rows[0].length + 1
  })
  const own = new Set(spots.map(String))
  for (const [i, j] of spots) if (!own.has(`${i},${j + 1}`)) canvas.put(i, j + 1, BANDS[2])
  for (const [i, j] of spots) canvas.put(i, j, face)
}

export { Canvas }
