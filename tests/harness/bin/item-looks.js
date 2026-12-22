#!/usr/bin/env node
// Compares the items in the chest pictures of real-client runs with the same items on the newest game.
// How to use it: docs/dev/REAL_CLIENTS.md. Needs no packages.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { apart, blank, itemsIn, paste, writePng } from '../lib/real-client/pictures.js'

const USAGE = `usage: node bin/item-looks.js --with <folder> [--over <n>] [--only <a,b>] [--out <file.png>] <folder...>

  <folder>   a session's folder with report.json and shots/, such as out/client-1.16.5/1.16.5/refract
  --with     the same on the newest game, with the same items ("newer <version>" in the scene)
  --over     list and draw an item when it is this far apart or more on one of the versions; default 6.
             0 is the same picture, 255 is black and white
  --only     these items instead
  --out      a picture with one row an item: the newest game first, then each folder as given
`
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { with: { type: 'string' }, over: { type: 'string', default: '6' }, only: { type: 'string' }, out: { type: 'string' } }
})
if (!values.with || !positionals.length) {
  process.stderr.write(USAGE)
  process.exit(2)
}

const over = Number(values.over)
const newest = itemsIn(values.with)
const runs = positionals.map(folder => ({ name: path.basename(path.dirname(path.resolve(folder))), items: itemsIn(folder) }))
const far = new Map([...newest].map(([name, look]) => [name, runs.map(r => r.items.has(name) ? apart(look, r.items.get(name)) : null)]))
for (const [i, run] of runs.entries()) {
  const all = [...far.values()].map(d => d[i]).filter(d => d !== null)
  const missing = [...run.items.keys()].filter(name => !newest.has(name)).length
  console.log(`${run.name}: ${all.length} items compared, ${all.filter(d => d === 0).length} the same, ${all.filter(d => d >= over).length} at ${over} or more${missing ? `, ${missing} the newest run has no picture of` : ''}`)
}

const only = values.only?.split(',')
const shown = [...far]
  .filter(([name, d]) => only ? only.includes(name) : Math.max(...d) >= over)
  .sort((a, b) => Math.max(...b[1]) - Math.max(...a[1]))
console.log(`\n${['row', 'item', ...runs.map(r => r.name)].join('\t')}`)
for (const [i, [name, d]] of shown.entries()) console.log([i + 1, name, ...d.map(n => n === null ? '-' : n.toFixed(1))].join('\t'))

if (values.out && shown.length) {
  const times = 3
  const slot = [...newest.values()][0].width * times
  const step = slot + 6
  const sheet = blank(step * (runs.length + 1), step * shown.length)
  for (const [y, [name]] of shown.entries()) {
    for (const [x, items] of [newest, ...runs.map(r => r.items)].entries()) if (items.has(name)) paste(sheet, items.get(name), x * step, y * step, times)
  }
  fs.writeFileSync(values.out, writePng(sheet))
}
