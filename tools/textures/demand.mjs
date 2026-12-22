import { Jar } from './jar.js'
import fs from 'node:fs'
import { blocks, states } from './data.js'
import { above, below } from './mappings.js'
import { partsOf, shapeOf } from './states.js'
// Lists what a client lacks, by shape: node tools/textures/demand.mjs 754 (needs build/textures/client-26.4.1.jar)
const jar = new Jar('26.4.1', '', fs.readFileSync('build/textures/client-26.4.1.jar'))
const protocol = Number(process.argv[2])
const [down, up] = [below(protocol), above(protocol)]
const out = {}
for (const b of blocks.values()) {
  const all = [...states(b)]
  const kept = all.filter(([id]) => up[down[id]] === id).length
  if (kept) { if (kept < all.length && process.argv[3]) console.log('partly', b.name, kept, all.length); continue }
  const def = jar.json(`blockstates/${b.name}.json`)
  const looks = new Map()
  for (const [id, props] of all) {
    const parts = partsOf(def, props)
    const key = JSON.stringify(parts) + (props.waterlogged === 'true' ? 'w' : '')
    if (!looks.has(key)) looks.set(key, { parts, ids: [] , s: shapeOf(jar, parts)})
    looks.get(key).ids.push(id)
  }
  const shapes = [...new Set([...looks.values()].map(l => l.s.shape))].sort().join('+')
  const l = [...looks.values()][0]
  ;(out[shapes] ??= []).push(`${b.name}(${looks.size}${l.s.tinted ? 't' : ''}${/box|plane/.test(shapes) ? ' ' + (l.s.box??[]).map(p => p.map(n=>Math.round(n*10)/10).join('-')).join('/') : ''})`)
}
for (const [k, v] of Object.entries(out)) console.log(`## ${k}: ${v.length}\n${v.join(' ')}`)
