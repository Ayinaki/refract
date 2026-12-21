// Minecraft's client, whose textures the packs show. Nothing of it is in the repository: `build.js`
// fetches it from Mojang to build/textures, and keeps in jar.json only where in it each file lies.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

/** The newest version Refract translates from. */
export const VERSION = '26.4.1'

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const ADDRESS = /^https:\/\/piston-data\.mojang\.com\/v1\/objects\/([0-9a-f]{40})\/client\.jar$/

// The plugin asks for one stretch of the jar at a time. A stretch may hold up to GAP bytes nobody
// needs between two files, and is at most MOST long: the plugin has 10 ms a tick to take it in.
const GAP = 48 * 1024
const MOST = 256 * 1024

const sha1 = bytes => createHash('sha1').update(bytes).digest('hex')

async function get (url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

/** The jar's bytes and its address, from `folder` if it is there and from Mojang if not. */
export async function fetchJar (folder) {
  const entry = JSON.parse(await get(MANIFEST)).versions.find(v => v.id === VERSION)
  if (!entry) throw new Error(`Mojang has no version ${VERSION}`)
  const { url, sha1: wanted, size } = JSON.parse(await get(entry.url)).downloads.client
  if (ADDRESS.exec(url)?.[1] !== wanted) throw new Error(`the client's address has changed its form: ${url}`)
  const file = path.join(folder, `client-${VERSION}.jar`)
  let bytes = fs.existsSync(file) ? fs.readFileSync(file) : null
  if (!bytes || sha1(bytes) !== wanted) {
    bytes = await get(url)
    if (bytes.length !== size || sha1(bytes) !== wanted) throw new Error(`${url} is not the file Mojang lists`)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(file, bytes)
  }
  return { url, bytes }
}

// The jar's files by path: where the packed bytes start, how many there are, and what the zip says
// about them.
function directory (jar) {
  const end = jar.lastIndexOf('PK\x05\x06', undefined, 'latin1')
  const files = new Map()
  let at = jar.readUInt32LE(end + 16)
  for (let left = jar.readUInt16LE(end + 10); left > 0; left--) {
    const [name, extra, comment] = [28, 30, 32].map(o => jar.readUInt16LE(at + o))
    const local = jar.readUInt32LE(at + 42)
    files.set(jar.toString('utf8', at + 46, at + 46 + name), {
      from: local + 30 + jar.readUInt16LE(local + 26) + jar.readUInt16LE(local + 28),
      packed: jar.readUInt32LE(at + 20),
      size: jar.readUInt32LE(at + 24),
      crc: jar.readUInt32LE(at + 16),
      method: jar.readUInt16LE(at + 10)
    })
    at += 46 + name + extra + comment
  }
  return files
}

/**
 * Where the textures `names` (such as `block/moss_block`) lie, in the jar's order, and the parts to
 * fetch: each with its SHA-256 and with how many of the files it holds.
 */
export function locate ({ url, bytes }, names) {
  const all = directory(bytes)
  const files = [...new Set(names)].map(name => {
    const found = all.get(`assets/minecraft/textures/${name}.png`)
    if (!found) throw new Error(`${VERSION} has no texture ${name}`)
    return { name, ...found }
  }).sort((a, b) => a.from - b.from)
  const parts = []
  for (const f of files) {
    const last = parts.at(-1)
    const to = f.from + f.packed
    if (last && f.from - last.to <= GAP && to - last.from <= MOST) {
      last.to = to
      last.files++
    } else parts.push({ from: f.from, to, files: 1 })
  }
  for (const p of parts) p.sha256 = createHash('sha256').update(bytes.subarray(p.from, p.to)).digest('hex')
  return { version: VERSION, url, parts, files }
}
