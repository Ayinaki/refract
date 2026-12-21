// Gets the English language file of the releases in protocols.mjs, for keys.mjs.
//
//   node tools/words/fetch.mjs <folder> [version ...]
//
// It reads only those files out of each client jar on Mojang's own server, by byte ranges. The
// files are Mojang's: keep the folder outside the repository. A file that is there is not
// fetched again.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { PROTOCOLS } from './protocols.mjs'

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const [folder, ...only] = process.argv.slice(2)
if (!folder) {
  console.error('usage: node tools/words/fetch.mjs <folder> [version ...]')
  process.exit(2)
}
fs.mkdirSync(folder, { recursive: true })

async function request (url, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers })
      if (!res.ok || (headers.Range && res.status !== 206)) throw new Error(`${url}: status ${res.status}`)
      return res
    } catch (e) {
      if (attempt === 5) throw e
      await new Promise(resolve => setTimeout(resolve, 500 * attempt))
    }
  }
}
const range = async (url, from, to) => Buffer.from(await (await request(url, { Range: `bytes=${from}-${to}` })).arrayBuffer())

// The files in the jar whose names `wanted` takes, as text: a zip's directory is at its end.
async function extract (url, size, wanted) {
  const tail = await range(url, Math.max(0, size - 65557), size - 1)
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error(`${url}: no zip directory`)
  const directoryAt = tail.readUInt32LE(end + 16)
  const directory = await range(url, directoryAt, directoryAt + tail.readUInt32LE(end + 12) - 1)
  const files = new Map()
  let p = 0
  while (p < directory.length && directory.readUInt32LE(p) === 0x02014b50) {
    const nameLength = directory.readUInt16LE(p + 28)
    const name = directory.toString('utf8', p + 46, p + 46 + nameLength)
    if (wanted.test(name)) {
      const at = directory.readUInt32LE(p + 42)
      const local = await range(url, at, at + 29)
      const start = at + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
      const raw = await range(url, start, start + directory.readUInt32LE(p + 20) - 1)
      files.set(name, (directory.readUInt16LE(p + 10) === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8'))
    }
    p += 46 + nameLength + directory.readUInt16LE(p + 30) + directory.readUInt16LE(p + 32)
  }
  return files
}

// `key=text` lines, as 1.12.2 and older have them.
function parseLang (text) {
  const table = {}
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('=')
    if (at > 0 && line[0] !== '#') table[line.slice(0, at)] = line.slice(at + 1)
  }
  return table
}

const releases = new Map((await (await request(MANIFEST)).json()).versions.map(v => [v.id, v.url]))
for (const id of PROTOCOLS.flatMap(([, first, last]) => last ? [first, last] : [first])) {
  const file = path.join(folder, `${id}.json`)
  if ((only.length && !only.includes(id)) || fs.existsSync(file)) continue
  if (!releases.has(id)) throw new Error(`Mojang's list has no ${id}`)
  const { url, size } = (await (await request(releases.get(id))).json()).downloads.client
  const files = await extract(url, size, /^assets\/minecraft\/lang\/(?:en_us\.(?:lang|json)|deprecated\.json)$/i)
  const deprecated = files.get('assets/minecraft/lang/deprecated.json')
  files.delete('assets/minecraft/lang/deprecated.json')
  const [[name, text]] = files
  const table = name.endsWith('json') ? JSON.parse(text) : parseLang(text)
  // From 1.21.2 the client applies this list to every language it loads.
  if (deprecated) {
    const { removed, renamed } = JSON.parse(deprecated)
    for (const key of removed) delete table[key]
    for (const [from, to] of Object.entries(renamed)) {
      const had = table[from]
      delete table[from]
      if (had === undefined) delete table[to]
      else table[to] = had
    }
  }
  fs.writeFileSync(file, JSON.stringify(table))
  console.log(id, Object.keys(table).length)
}
