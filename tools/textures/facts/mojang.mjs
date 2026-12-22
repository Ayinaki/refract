// A client with its libraries, as Mojang gives them, to start its registries with.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { fetchJar } from '../jar.js'

const JARS = fileURLToPath(new URL('../../../build/textures', import.meta.url))

async function get ({ url, sha1 }, file) {
  if (fs.existsSync(file)) return file
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha1').update(bytes).digest('hex') !== sha1) throw new Error(`${url} is not the file Mojang lists`)
  fs.writeFileSync(file, bytes)
  return file
}

let versions
/** { jars: the client of `version` and its libraries, names: its list of names, if there is one }, kept in `folder`. */
export async function clientOf (version, folder) {
  const libraries = path.resolve(folder, 'libraries')
  fs.mkdirSync(libraries, { recursive: true })
  versions ??= (await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json()).versions
  const meta = await (await fetch(versions.find(v => v.id === version).url)).json()
  await fetchJar(version, JARS)
  const wanted = meta.libraries.map(l => l.downloads?.artifact).filter(a => a && !/natives/.test(a.path))
  const jars = await Promise.all(wanted.map(a => get(a, path.join(libraries, path.basename(a.path)))))
  const names = meta.downloads.client_mappings
  return { jars: [path.join(JARS, `client-${version}.jar`), ...new Set(jars)], names: names && await get(names, path.resolve(folder, `${version}.txt`)) }
}
