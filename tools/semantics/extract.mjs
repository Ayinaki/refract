// Runs java/Facts.java over the server jar of every release protocol, and java/OldRegistries.java and
// java/OldSizes.java over the ones without a registry report (1.8 to 1.13.2).
//
//   node tools/semantics/extract.mjs --ref <folder with the jars> --out <folder outside the repository>
//
// It looks for `<version>/server.jar`, `<version>/versions/<version>/server-<version>.jar`,
// `<version>.jar` and `server-<version>.jar` one or two levels below `--ref`, and for Mojang's
// mappings next to them. What it writes is raw, one JSON file per protocol; compile.mjs makes
// the tables under data/semantics from it.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PROTOCOLS, RELEASES } from '../../tests/harness/lib/versions.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => s.trim().split(/ (.*)/s)))
if (!args.ref || !args.out) throw new Error('usage: extract.mjs --ref <jars> --out <folder> [--only <protocol>,...]')
fs.mkdirSync(args.out, { recursive: true })
const areas = fs.readdirSync(args.ref, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(args.ref, e.name))

function first (version, names) {
  for (const area of areas) {
    for (const name of names) {
      const file = path.join(area, name.replaceAll('$', version))
      if (fs.existsSync(file) && fs.statSync(file).size > 0) return file
    }
  }
  return null
}

function sources (protocol) {
  for (const version of [...RELEASES.get(protocol)].reverse()) {
    const jar = first(version, ['$/versions/$/server-$.jar', '$/server-inner.jar', '$/real.jar', 'run/versions/$/server-$.jar', '$/server.jar', '$.jar', 'server-$.jar'])
    if (jar) return { protocol, version, jar, mappings: first(version, ['$/server-mappings.txt', '$/server_mappings.txt', '$/mappings.txt']) }
  }
  return { protocol, version: RELEASES.get(protocol).at(-1), jar: null, mappings: null }
}

const work = PROTOCOLS.map(sources)
const missing = work.filter(w => !w.jar || (w.protocol >= 498 && w.protocol < 775 && !w.mappings))
for (const w of missing) console.error(`${w.protocol} (${w.version}): no ${w.jar ? 'mappings' : 'jar'}`)
fs.writeFileSync(path.join(args.out, 'sources.json'), JSON.stringify(work, null, 1))

const java = (w, file, ...rest) => new Promise((resolve, reject) => execFile('java', ['-Xmx512m', path.join(here, 'java', file), ...rest], { maxBuffer: 1 << 26, cwd: args.out },
  (error, _, stderr) => error ? reject(new Error(`${w.version}, ${file}: ${stderr.slice(0, 500)}`)) : resolve()))
const only = args.only?.split(',').map(Number)
const queue = work.filter(w => w.jar && (!only || only.includes(w.protocol)))
await Promise.all(Array.from({ length: Math.min(2, os.cpus().length) }, async () => {
  for (let w; (w = queue.shift());) {
    const out = path.join(args.out, `${w.protocol}.json`)
    await java(w, 'Facts.java', w.jar, w.mappings ?? '-', out)
    if (w.protocol <= 404) {
      await java(w, 'OldRegistries.java', w.jar, path.join(args.out, `${w.protocol}.registries.json`))
      await java(w, 'OldSizes.java', w.jar, path.join(args.out, `${w.protocol}.sizes.json`))
    }
    const f = JSON.parse(fs.readFileSync(out))
    console.log(w.protocol, w.version, f.enums.length, 'enums', f.classes.filter(c => c.data).length, 'synched', f.reads.length, 'reads')
  }
}))
