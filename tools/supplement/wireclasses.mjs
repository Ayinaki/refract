// Narrows classdiff.mjs's list to the classes whose wire view (lib/wireview.mjs) changed: the
// classes whose packet or type layouts must be re-checked by hand for a new version.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/wireclasses.mjs <old> <new> [--diff] [--only=<text>...]
//
// With --diff it prints the wire views' differences too. With --only, only classes whose name
// contains one of the texts.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { cacheDir, toolsDir } from './lib/common.mjs'
import { wireView } from './lib/wireview.mjs'

const args = process.argv.slice(2)
const showDiff = args.includes('--diff')
const only = args.filter(a => a.startsWith('--only=')).map(a => a.slice(7))
const [oldV, newV] = args.filter(a => !a.startsWith('--'))
const root = path.join(cacheDir(), 'classtext')
const diff = execFileSync(process.execPath, [path.join(toolsDir, 'classdiff.mjs'), oldV, newV], { encoding: 'utf8', maxBuffer: 1 << 26 })
  .trim().split('\n').filter(Boolean).map(l => [l[0], l.slice(2)])
const text = (v, n) => {
  const f = path.join(root, v, n + '.txt')
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''
}
// A class that moved to another package between the versions shows as removed and added. Pair
// them by simple name, and read the old version with the new names so a move alone is no change.
const simple = n => n.slice(n.lastIndexOf('/') + 1)
const removed = diff.filter(([k]) => k === '-').map(([, n]) => n)
const added = diff.filter(([k]) => k === '+').map(([, n]) => n)
const moves = new Map()
for (const r of removed) {
  const same = added.filter(a => simple(a) === simple(r))
  if (same.length === 1 && removed.filter(x => simple(x) === simple(r)).length === 1) moves.set(r, same[0])
}
const renames = [...moves].sort((a, b) => b[0].length - a[0].length)
const renamed = t => {
  for (const [from, to] of renames) {
    t = t.split(from + ';').join(to + ';').split(from + '.').join(to + '.').split(from + ':').join(to + ':')
      .split(from.replaceAll('/', '.') + ' ').join(to.replaceAll('/', '.') + ' ')
      .split(from.replaceAll('/', '.') + '(').join(to.replaceAll('/', '.') + '(')
      .split(from.replaceAll('/', '.') + ',').join(to.replaceAll('/', '.') + ',')
      .split(from.replaceAll('/', '.') + '>').join(to.replaceAll('/', '.') + '>')
      .split(from.replaceAll('/', '.') + ';').join(to.replaceAll('/', '.') + ';')
      .split(from.replaceAll('/', '.') + '$').join(to.replaceAll('/', '.') + '$')
      .split(from + '$').join(to + '$')
  }
  return t
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wireview-'))
const movedTo = new Set(moves.values())
for (const [kind, n] of diff) {
  if (moves.has(n)) continue
  const oldName = movedTo.has(n) ? [...moves].find(([, to]) => to === n)[0] : n
  const a = wireView(renamed(text(oldV, oldName)))
  const b = wireView(text(newV, n))
  if (a === b) continue
  if (only.length && !only.some(o => n.includes(o))) continue
  console.log(`${oldName === n ? kind : 'moved from ' + oldName + ' to'} ${n}`)
  if (showDiff) {
    fs.writeFileSync(path.join(tmp, 'a'), a + '\n')
    fs.writeFileSync(path.join(tmp, 'b'), b + '\n')
    const r = spawnSync('git', ['diff', '--no-index', '-U3', path.join(tmp, 'a'), path.join(tmp, 'b')], { encoding: 'utf8' })
    console.log(r.stdout.split('\n').slice(4).join('\n'))
  }
}
fs.rmSync(tmp, { recursive: true, force: true })
