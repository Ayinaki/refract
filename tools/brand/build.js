// Draws assets/brand. `node build.js` writes the pictures, `--release 0.2.0` a release card and
// `--animation` the film (needs ffmpeg).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Resvg } from '@resvg/resvg-js'
import { PICTURES, releaseCard } from './pictures.js'

const { values: options } = parseArgs({ options: { out: { type: 'string' }, release: { type: 'string' }, animation: { type: 'boolean' } } })
const out = options.out ?? fileURLToPath(new URL('../../assets/brand/', import.meta.url))
fs.mkdirSync(out, { recursive: true })

function save (name, svg, [width, ...more] = []) {
  fs.writeFileSync(path.join(out, `${name}.svg`), svg)
  const png = (file, value) => fs.writeFileSync(path.join(out, file), new Resvg(svg, { fitTo: { mode: 'width', value } }).render().asPng())
  if (width) png(`${name}.png`, width)
  for (const w of more) png(`${name}-${w}.png`, w)
}

if (options.release) save('release', releaseCard(options.release), [1280])
else if (options.animation) await (await import('./animation.js')).film(out)
else for (const [name, [draw, ...widths]] of Object.entries(PICTURES)) save(name, draw(), widths)
