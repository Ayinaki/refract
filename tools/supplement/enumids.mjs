// Prints the bytes each enum constant is written as by the enum's own static StreamCodec fields,
// using java/EnumIds.java against a version's server jar: the wire IDs, read from vanilla itself.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/enumids.mjs <version> <class>... [--diff <other version>]
//
// Classes are binary names such as net/minecraft/world/entity/Pose or net.minecraft.world.Difficulty.
// With --diff, prints only the classes whose bytes differ between the two versions.

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { cacheDir, toolsDir } from './lib/common.mjs'

function jars (dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) jars(p, out)
    else if (e.name.endsWith('.jar')) out.push(p)
  }
  return out
}

export function enumIds (version, classes) {
  const dir = path.join(cacheDir(), version)
  const cp = [...jars(path.join(dir, 'versions')), ...jars(path.join(dir, 'libraries'))].join(path.delimiter)
  const work = path.join(dir, 'extract')
  fs.mkdirSync(work, { recursive: true })
  const r = spawnSync('java', ['-cp', cp, path.join(toolsDir, 'java', 'EnumIds.java'), ...classes],
    { cwd: work, encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.status !== 0) {
    console.error(r.stdout, r.stderr)
    throw new Error(`${version}: EnumIds failed`)
  }
  return r.stdout.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l))
}

if (process.argv[1] && path.basename(process.argv[1]) === 'enumids.mjs') {
  const args = process.argv.slice(2)
  const d = args.indexOf('--diff')
  const other = d >= 0 ? args.splice(d, 2)[1] : null
  const [version, ...classes] = args
  if (!version || !classes.length) {
    console.error('usage: enumids.mjs <version> <class>... [--diff <other version>]')
    process.exit(2)
  }
  const now = enumIds(version, classes)
  if (!other) {
    for (const e of now) console.log(JSON.stringify(e))
  } else {
    const key = e => `${e.class} ${e.field ?? ''}`
    const before = new Map(enumIds(other, classes).map(e => [key(e), e]))
    for (const e of now) {
      const b = before.get(key(e))
      if (!b) console.log(`new   ${key(e)} ${JSON.stringify(e.values ?? e.error)}`)
      else if (JSON.stringify(b) !== JSON.stringify(e)) console.log(`diff  ${key(e)}\n  ${other}: ${JSON.stringify(b.values ?? b.error)}\n  ${version}: ${JSON.stringify(e.values ?? e.error)}`)
    }
    for (const k of before.keys()) if (!now.some(e => key(e) === k)) console.log(`gone  ${k}`)
  }
}
