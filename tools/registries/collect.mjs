// Writes data/registries: what every version of the game calls its blocks, items, entities and the rest, by number,
// as the game itself says.
//   node tools/registries/collect.mjs <folder outside the repository>
// The folder gets each version's server, from Mojang, and its answers: 1.13 and newer report them, the older ones
// and what 1.13 leaves out are read from the running game by OldRegistries.java. Three run at a time. What is
// already there is not made again.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { KINDS, write } from './lists.mjs'

// The last release of each protocol.
export const VERSIONS = {
  47: '1.8.9', 107: '1.9', 108: '1.9.1', 109: '1.9.2', 110: '1.9.4', 210: '1.10.2', 315: '1.11', 316: '1.11.2', 335: '1.12', 338: '1.12.1', 340: '1.12.2',
  393: '1.13', 401: '1.13.1', 404: '1.13.2', 477: '1.14', 480: '1.14.1', 485: '1.14.2', 490: '1.14.3', 498: '1.14.4', 573: '1.15', 575: '1.15.1', 578: '1.15.2',
  735: '1.16', 736: '1.16.1', 751: '1.16.2', 753: '1.16.3', 754: '1.16.5', 755: '1.17', 756: '1.17.1', 757: '1.18.1', 758: '1.18.2', 759: '1.19', 760: '1.19.2',
  761: '1.19.3', 762: '1.19.4', 763: '1.20.1', 764: '1.20.2', 765: '1.20.4', 766: '1.20.6', 767: '1.21.1', 768: '1.21.3', 769: '1.21.4', 770: '1.21.5',
  771: '1.21.6', 772: '1.21.8', 773: '1.21.10', 774: '1.21.11', 775: '26.1.2', 776: '26.2', 777: '26.3', 778: '26.4', 779: '26.4.1'
}
const OLD = fileURLToPath(new URL('./OldRegistries.java', import.meta.url))
const OUT = fileURLToPath(new URL('../../data/registries/', import.meta.url))
const REPORTED = { item: 'item', entity_type: 'entity_type', particle: 'particle_type', sound: 'sound_event', effect: 'mob_effect', enchantment: 'enchantment', biome: 'biome' }
const run = promisify(execFile)
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const plain = name => name.replace(/^minecraft:/, '')

async function server (version, folder, manifest) {
  const file = path.join(folder, 'server.jar')
  if (fs.existsSync(file)) return file
  const { url, sha1 } = (await (await fetch(manifest.find(v => v.id === version).url)).json()).downloads.server
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha1').update(bytes).digest('hex') !== sha1) throw new Error(`${url} is not the file Mojang lists`)
  fs.writeFileSync(file, bytes)
  return file
}

/** A block with its properties in the order that numbers its states: `lever[face=floor,wall,ceiling;…;powered]#9`. */
function described (name, { properties = {}, states }) {
  // The report has them in another order now and then. The one that changes first between neighbours comes last.
  const each = ([key]) => states.findIndex(s => s.properties[key] !== states[0].properties[key])
  const kinds = Object.entries(properties).sort((a, b) => each(b) - each(a)).map(([key]) => {
    const values = [...new Set(states.map(s => s.properties[key]))]
    if (values.join() === 'true,false') return key
    const numbers = values.every((v, i) => Number(v) === Number(values[0]) + i)
    return `${key}=${numbers && values.length > 1 ? `${values[0]}-${values.at(-1)}` : values.join(',')}`
  })
  const first = states[0].id, usual = states.find(s => s.default).id - first
  if (states.some((s, i) => s.id !== first + i)) throw new Error(`${name}: its states are not in a row`)
  return `${plain(name)}${kinds.length ? `[${kinds.join(';')}]` : ''}${usual ? `#${usual}` : ''}`
}

/** Each kind of `version` as a list with its names where their numbers are, and nothing where there are none. */
async function lists (protocol, version, folder, manifest) {
  fs.mkdirSync(folder, { recursive: true })
  const out = {}
  const reports = path.join(folder, 'generated/reports')
  if (protocol >= 393 && !fs.existsSync(path.join(reports, 'blocks.json'))) {
    const jar = await server(version, folder, manifest)
    await run('java', ['-Xmx1g', '-DbundlerMainClass=net.minecraft.data.Main', ...(protocol < 757 ? ['-cp', jar, 'net.minecraft.data.Main'] : ['-jar', jar]), '--reports', '--server', '--output', 'generated'], { cwd: folder, maxBuffer: 1 << 26 })
  }
  if (protocol >= 477) {
    const all = read(path.join(reports, 'registries.json'))
    for (const [kind, name] of Object.entries(REPORTED)) {
      const registry = all[`minecraft:${name}`]
      if (!registry) continue
      out[kind] = []
      for (const [n, { protocol_id: id }] of Object.entries(registry.entries)) out[kind][id] = plain(n)
    }
  } else {
    const answers = path.join(folder, 'old.json')
    if (!fs.existsSync(answers)) await run('java', ['-Xmx700m', OLD, await server(version, folder, manifest), answers], { cwd: folder, maxBuffer: 1 << 26 })
    const { block, block_state: states, ...rest } = read(answers)
    for (const [kind, names] of Object.entries(rest)) {
      out[kind] = []
      for (const [id, name] of Object.entries(names)) out[kind][id] = name.replaceAll(' ', '_')
    }
    if (protocol < 393) {
      out.block = []
      for (const [id, name] of Object.entries(block)) out.block[id] = `${name}:${Object.keys(states).map(Number).filter(s => s >> 4 === Number(id)).map(s => s & 15).join(',')}`
    }
  }
  if (protocol >= 393) {
    out.block = Object.entries(read(path.join(reports, 'blocks.json'))).sort(([, a], [, b]) => a.states[0].id - b.states[0].id).map(([n, b]) => described(n, b))
  }
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const cache = process.argv[2]
  if (!cache) throw new Error('usage: collect.mjs <folder outside the repository>')
  const manifest = (await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json()).versions
  const found = {}
  const waiting = Object.entries(VERSIONS)
  await Promise.all([1, 2, 3].map(async () => {
    for (let next; (next = waiting.shift());) {
      const [protocol, version] = next
      found[protocol] = await lists(Number(protocol), version, path.resolve(cache, version), manifest)
      console.log(version, Object.entries(found[protocol]).map(([k, l]) => `${l.filter(Boolean).length} ${k}`).join(', '))
    }
  }))
  fs.mkdirSync(OUT, { recursive: true })
  for (const kind of KINDS) {
    const each = Object.keys(VERSIONS).filter(p => found[p][kind]).map(p => [Number(p), VERSIONS[p], found[p][kind]])
    fs.writeFileSync(path.join(OUT, `${kind}.txt`), write(kind, each))
  }
}
