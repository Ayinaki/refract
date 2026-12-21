// The film: the first gallery picture builds up, then a player on 1.8 says hi. The message goes
// through the prism to the server and out to everyone. Needs ffmpeg on the PATH.
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { renderAsync } from '@resvg/resvg-js'
import { text } from './pixel.js'
import { BANDS, INK, WHITE, bandCenter } from './prism.js'
import { CLIENTS, SCENE, versions } from './pictures.js'

const FPS = 20
const LENGTH = 11
const END = 128 // the right edge of the grid
const split = SCENE.cx - 3

const part = (t, from, to) => Math.max(0, Math.min(1, (t - from) / (to - from)))
const ease = t => 1 - (1 - t) ** 3
const between = (t, from, to) => t >= from && t < to

function packet (canvas, x, band) {
  const inBeam = x < split
  const y = Math.round(bandCenter(SCENE, band, x) - 0.5)
  const large = inBeam || x > split + 14 ? 1 : 0
  if (large) canvas.box(Math.round(x) - 2, y - 2, 5, 5, INK)
  canvas.box(Math.round(x) - large, y - large, 1 + 2 * large, 1 + 2 * large, inBeam ? BANDS[2] : band < 2 ? BANDS[3] : WHITE)
}

function bubble (canvas, i) {
  const x = i === 0 ? 93 : 85
  const y = 11 + 14 * i - 1
  canvas.box(x, y + 1, 10, 8, INK)
  canvas.box(x + 1, y, 8, 10, INK)
  canvas.box(x + 10, y + 4, 1, 3, INK)
  canvas.box(x + 1, y + 1, 8, 8, WHITE)
  canvas.box(x + 9, y + 5, 1, 1, WHITE)
  return text('hi', 15 * (x + 5), 15 * (y + 5) + 30, 4, INK, 'middle')
}

function frame (t) {
  const out = 1 - ease(part(t, LENGTH, LENGTH + 0.8)) // the loop folds up again after the film ends
  const visible = t < LENGTH
  const extra = canvas => {
    if (between(t, 4.9, 6.4)) packet(canvas, 92 * (1 - part(t, 4.9, 6.4)), 0)
    if (between(t, 6.7, 8.2)) CLIENTS.forEach((_, i) => packet(canvas, (i ? 84 : 92) * part(t, 6.7, 8.2), i))
    return CLIENTS.map((_, i) => between(t, i ? 8.1 + 0.15 * i : 4.5, i ? 9.8 : 6.4) ? bubble(canvas, i) : '').join('')
  }
  return versions({
    shown: Math.round(SCENE.rows * (visible ? ease(part(t, 0, 0.8)) : out)),
    light: Math.round(SCENE.cx * (visible ? part(t, 0.6, 1.1) : out)),
    reach: Math.round(split + (END - split) * (visible ? ease(part(t, 1.1, 1.9)) : out)),
    clients: CLIENTS.map((_, i) => {
      const age = t - 1.7 - 0.2 * i
      return !visible || age < 0 ? null : age < 0.1 ? 2 : age < 0.15 ? 1 : 0
    }),
    letters: n => {
      const age = t - 2.4 - 0.08 * n
      return !visible || age < 0 ? null : Math.round(20 * (1 - part(age, 0, 0.25)) ** 2)
    },
    tagline: between(t, 3.3, LENGTH),
    server: between(t, 3.6, LENGTH),
    extra
  })
}

async function encode (file, times, width, args) {
  const height = width * 9 / 16
  const ffmpeg = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', `${FPS}`, '-i', '-', ...args, file], { stdio: ['pipe', 'inherit', 'inherit'] })
  const closed = once(ffmpeg, 'close')
  const frames = times.map(frame)
  const drawn = new Map()
  for (let i = 0; i < frames.length; i++) {
    for (const svg of frames.slice(i, i + 8)) { // draw a few frames ahead, in parallel
      if (!drawn.has(svg)) drawn.set(svg, renderAsync(svg, { fitTo: { mode: 'width', value: width } }))
    }
    const { pixels } = await drawn.get(frames[i])
    if (frames[i + 1] !== frames[i]) drawn.delete(frames[i])
    if (!ffmpeg.stdin.write(pixels)) await once(ffmpeg.stdin, 'drain')
  }
  ffmpeg.stdin.end()
  const [code] = await closed
  if (code !== 0) throw new Error(`ffmpeg failed on ${file}`)
}

export async function film (out) {
  const times = (from, to) => Array.from({ length: Math.round((to - from) * FPS) }, (_, i) => from + i / FPS)
  await Promise.all([
    encode(path.join(out, 'refract.webm'), times(0, LENGTH), 1920, [
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libvpx-vp9', '-crf', '18', '-b:v', '0', '-row-mt', '1', '-an', '-fflags', '+bitexact'
    ]),
    // The GIF starts on the finished picture, which is what a reader with animation off sees.
    encode(path.join(out, 'refract.gif'), [...times(3.8, LENGTH + 0.9), ...times(0, 3.8)], 1024, [
      '-vf', 'split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0'
    ])
  ])
}
