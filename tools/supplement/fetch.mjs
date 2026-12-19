// Downloads the official server jar of each version through Mojang's version manifest, checks
// its SHA-1, and runs the jar's bundled data generator to produce the reports.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/fetch.mjs [version...]
//
// With no versions it fetches the baseline and every supplement version in versions.json.
// Everything lands in <SUPPLEMENT_CACHE>/<version>/: server.jar, generated/reports/ and
// generated/data/, and en_us.json, the English names, read from the client jar for display names.
// A jar that is already there with the right hash is kept, and so are reports already made.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { VERSIONS, cacheDir } from './lib/common.mjs'

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'

async function getJson (url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  return r.json()
}

function sha1 (file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex')
}

async function fetchVersion (manifest, version) {
  const dir = path.join(cacheDir(), version)
  fs.mkdirSync(dir, { recursive: true })
  const entry = manifest.versions.find(v => v.id === version)
  if (!entry) throw new Error(`${version} is not in Mojang's version manifest`)
  const meta = await getJson(entry.url)
  fs.writeFileSync(path.join(dir, 'version-meta.json'), JSON.stringify(meta, null, 2))
  const server = meta.downloads.server
  const jar = path.join(dir, 'server.jar')
  if (!fs.existsSync(jar) || sha1(jar) !== server.sha1) {
    console.log(`${version}: downloading ${server.url}`)
    const r = await fetch(server.url)
    if (!r.ok) throw new Error(`${server.url}: HTTP ${r.status}`)
    fs.writeFileSync(jar, Buffer.from(await r.arrayBuffer()))
    if (sha1(jar) !== server.sha1) throw new Error(`${version}: server.jar SHA-1 mismatch`)
  }
  const reports = path.join(dir, 'generated', 'reports', 'packets.json')
  if (!fs.existsSync(reports)) {
    console.log(`${version}: running the data generator`)
    // The bundler unpacks its libraries next to where it runs, so run it inside the cache dir.
    const r = spawnSync('java', ['-DbundlerMainClass=net.minecraft.data.Main', '-jar', 'server.jar',
      '--reports', '--server', '--output', 'generated'], { cwd: dir, stdio: 'inherit' })
    if (r.status !== 0 || !fs.existsSync(reports)) throw new Error(`${version}: data generator failed`)
  }
  const lang = path.join(dir, 'en_us.json')
  if (!fs.existsSync(lang)) {
    const client = meta.downloads.client
    const cjar = path.join(dir, 'client.jar')
    if (!fs.existsSync(cjar) || sha1(cjar) !== client.sha1) {
      console.log(`${version}: downloading ${client.url}`)
      const r = await fetch(client.url)
      if (!r.ok) throw new Error(`${client.url}: HTTP ${r.status}`)
      fs.writeFileSync(cjar, Buffer.from(await r.arrayBuffer()))
      if (sha1(cjar) !== client.sha1) throw new Error(`${version}: client.jar SHA-1 mismatch`)
    }
    const r = spawnSync('jar', ['xf', 'client.jar', 'assets/minecraft/lang/en_us.json'], { cwd: dir, stdio: 'inherit' })
    if (r.status !== 0) throw new Error(`${version}: could not read en_us.json from client.jar`)
    fs.renameSync(path.join(dir, 'assets', 'minecraft', 'lang', 'en_us.json'), lang)
    fs.rmSync(path.join(dir, 'assets'), { recursive: true, force: true })
  }
  console.log(`${version}: ok, java ${meta.javaVersion?.majorVersion}, ${server.sha1}`)
}

const wanted = process.argv.slice(2)
const versions = wanted.length
  ? wanted
  : [VERSIONS.baseline.version, ...VERSIONS.versions.map(v => v.version)]
const manifest = await getJson(MANIFEST)
for (const v of versions) await fetchVersion(manifest, v)
