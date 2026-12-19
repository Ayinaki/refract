// Runs java/Extract.java against each version's server jar and its libraries, writing
// <SUPPLEMENT_CACHE>/<version>/facts.json. Needs fetch.mjs to have run first: the data generator
// run unpacks the jar's libraries into the cache.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/extract.mjs [version...]

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { VERSIONS, cacheDir, toolsDir } from './lib/common.mjs'

function jars (dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) jars(p, out)
    else if (e.name.endsWith('.jar')) out.push(p)
  }
  return out
}

const wanted = process.argv.slice(2)
const versions = wanted.length ? wanted : [VERSIONS.baseline.version, ...VERSIONS.versions.map(v => v.version)]
for (const v of versions) {
  const dir = path.join(cacheDir(), v)
  const cp = [...jars(path.join(dir, 'versions')), ...jars(path.join(dir, 'libraries'))].join(path.delimiter)
  const work = path.join(dir, 'extract')
  fs.mkdirSync(work, { recursive: true })
  const out = path.join(dir, 'facts.json')
  const r = spawnSync('java', ['-cp', cp, path.join(toolsDir, 'java', 'Extract.java'), out], { cwd: work, encoding: 'utf8' })
  if (r.status !== 0) {
    console.error(r.stdout, r.stderr)
    throw new Error(`${v}: Extract failed`)
  }
  JSON.parse(fs.readFileSync(out, 'utf8'))
  console.log(`${v}: ${out}`)
}
