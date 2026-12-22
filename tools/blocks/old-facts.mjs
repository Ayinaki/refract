// Runs OldBlockFacts.java on the servers of 1.8.9 to 1.13.2, which it gets from Mojang:
//   node tools/blocks/old-facts.mjs <folder outside the repository> [version...]
// The folder gets each server and its answers, <version>.json. Three run at a time, in a few seconds.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const VERSIONS = ['1.8.9', '1.9.4', '1.10.2', '1.11.2', '1.12.2', '1.13.2']
const PROGRAM = fileURLToPath(new URL('./OldBlockFacts.java', import.meta.url))
const [folder, ...asked] = process.argv.slice(2)
if (!folder) throw new Error('usage: old-facts.mjs <folder> [version...]')
const out = path.resolve(folder)
fs.mkdirSync(path.join(out, 'servers'), { recursive: true })

async function server (version, versions) {
  const file = path.join(out, 'servers', `${version}.jar`)
  if (fs.existsSync(file)) return file
  const { url, sha1 } = (await (await fetch(versions.find(v => v.id === version).url)).json()).downloads.server
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha1').update(bytes).digest('hex') !== sha1) throw new Error(`${url} is not the file Mojang lists`)
  fs.writeFileSync(file, bytes)
  return file
}

const { versions } = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json()
const waiting = asked.length ? asked : VERSIONS
await Promise.all([1, 2, 3].map(async () => {
  for (let version; (version = waiting.shift());) {
    const answers = path.join(out, `${version}.json`)
    try {
      await promisify(execFile)('java', ['-Xmx700m', PROGRAM, await server(version, versions), answers], { cwd: out, maxBuffer: 1 << 26 })
      const { blocks } = JSON.parse(fs.readFileSync(answers, 'utf8'))
      console.log(version, Object.keys(blocks).length, 'blocks,', Object.values(blocks).reduce((n, b) => n + Object.keys(b.states).length, 0), 'states')
    } catch (e) {
      console.log(version, 'failed:', String(e.stderr ?? e).split('\n').filter(l => !l.startsWith('WARNING')).slice(0, 8).join('\n'))
      process.exitCode = 1
    }
  }
}))
