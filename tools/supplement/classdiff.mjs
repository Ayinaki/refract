// Lists the classes that differ between two versions' jars, as disassembled by java/ClassText.java,
// so that the packet layouts to re-check by hand are the ones whose code changed.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/classdiff.mjs <old> <new> [prefix...]
//
// Prints one line per class: `+` added, `-` removed, `~` changed. With prefixes, only classes
// whose path starts with one of them (such as net/minecraft/network/). Read a changed class's
// diff with `git diff --no-index -w <cache>/classtext/<old>/<class>.txt <cache>/classtext/<new>/<class>.txt`.

import fs from 'node:fs'
import path from 'node:path'
import { cacheDir } from './lib/common.mjs'

function walk (dir, base = dir, out = new Map()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, base, out)
    else out.set(path.relative(base, p).split(path.sep).join('/').replace(/\.txt$/, ''), p)
  }
  return out
}

const [oldV, newV, ...prefixes] = process.argv.slice(2)
if (!oldV || !newV) {
  console.error('usage: classdiff.mjs <old> <new> [prefix...]')
  process.exit(2)
}
const root = path.join(cacheDir(), 'classtext')
const a = walk(path.join(root, oldV))
const b = walk(path.join(root, newV))
// javap pads constant pool references to a width that depends on the index, so compare
// with runs of spaces collapsed.
const norm = f => fs.readFileSync(f, 'utf8').replace(/[ \t]+/g, ' ')
const keep = n => prefixes.length === 0 || prefixes.some(p => n.startsWith(p))
const names = [...new Set([...a.keys(), ...b.keys()])].filter(keep).sort()
for (const n of names) {
  if (!a.has(n)) console.log('+ ' + n)
  else if (!b.has(n)) console.log('- ' + n)
  else if (norm(a.get(n)) !== norm(b.get(n))) console.log('~ ' + n)
}
