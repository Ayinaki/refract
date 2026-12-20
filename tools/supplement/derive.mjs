// Writes the supplement folders of versions whose packets are known to be a neighbour's, for a
// version minecraft-data has no folder for (derived.json lists them, with the reason).
//
//     MINECRAFT_DATA=<dir> node tools/supplement/derive.mjs [version...]
//
// The folder holds two files: `protocol.json`, a byte-for-byte copy of the named version's in
// minecraft-data, and `version.json` with `derivedFrom` set. tools/datagen refuses a derived folder
// whose `protocol.json` is no longer the named version's, and says so in the step files it writes.
// Evidence that the packets really are the neighbour's (a class comparison of the jars, the data
// generator's reports, and check/capture114.mjs) is written down in data/supplement/README.md.

import fs from 'node:fs'
import path from 'node:path'
import { mcDataDir, readJson, supplementDir, toolsDir, writeJson } from './lib/common.mjs'

const derived = readJson(path.join(toolsDir, 'derived.json')).versions
const wanted = process.argv.slice(2)
const mc = mcDataDir()
const paths = readJson(path.join(mc, 'data', 'dataPaths.json')).pc

for (const d of derived) {
  if (wanted.length && !wanted.includes(d.version)) continue
  const rel = paths[d.from]?.protocol
  if (!rel) throw new Error(`minecraft-data has no protocol.json for ${d.from}, which ${d.version} is derived from`)
  const dir = path.join(supplementDir, 'pc', d.version)
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(mc, 'data', rel, 'protocol.json'), path.join(dir, 'protocol.json'))
  writeJson(path.join(dir, 'version.json'), {
    version: d.protocol,
    minecraftVersion: d.version,
    majorVersion: d.majorVersion,
    releaseType: 'release',
    derivedFrom: d.from
  })
  console.log(`${d.version} (${d.protocol}): protocol.json copied from minecraft-data ${rel}`)
}
