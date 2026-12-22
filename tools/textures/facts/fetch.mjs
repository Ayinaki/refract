// Fetches what BlockFacts.java needs to start a client's registries, from Mojang, and runs it:
//   node tools/textures/facts/fetch.mjs <folder outside the repository> [version...]
// The folder gets each client's libraries and its answers, <version>.json.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { fetchJar } from '../jar.js'
import { CLIENTS } from '../clients.js'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const JARS = fileURLToPath(new URL('../../../build/textures', import.meta.url))
const [folder, ...asked] = process.argv.slice(2)
const libraries = path.join(folder, 'libraries')
fs.mkdirSync(libraries, { recursive: true })

async function get ({ url, sha1 }, file) {
  if (fs.existsSync(file)) return file
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha1').update(bytes).digest('hex') !== sha1) throw new Error(`${url} is not the file Mojang lists`)
  fs.writeFileSync(file, bytes)
  return file
}

const { versions } = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json()
const all = [...CLIENTS.map(c => c.version), '26.4.1'].filter(v => !/^1\.([89]|1[0-3])(\.|$)/.test(v))
for (const version of asked.length ? asked : all) {
  const meta = await (await fetch(versions.find(v => v.id === version).url)).json()
  await fetchJar(version, JARS)
  const wanted = meta.libraries.map(l => l.downloads?.artifact).filter(a => a && !/natives/.test(a.path))
  const jars = await Promise.all(wanted.map(a => get(a, path.join(libraries, path.basename(a.path)))))
  const names = meta.downloads.client_mappings
  const extra = names ? [await get(names, path.join(folder, `${version}.txt`))] : []
  const classes = [path.join(JARS, `client-${version}.jar`), ...new Set(jars)].join(path.delimiter)
  const out = path.join(folder, `${version}.json`)
  try {
    execFileSync('java', ['-Xmx1500m', '-cp', classes, path.join(HERE, 'BlockFacts.java'), out, ...extra], { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] })
    console.log(version, Object.keys(JSON.parse(fs.readFileSync(out, 'utf8')).blocks).length, 'blocks')
  } catch (e) {
    console.log(version, 'failed:', String(e.stderr).split('\n').filter(l => !l.startsWith('WARNING')).slice(0, 12).join('\n'))
  }
}
