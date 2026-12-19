// Shared paths and helpers for the supplement tools.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const toolsDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const repoDir = path.resolve(toolsDir, '..', '..')
export const supplementDir = path.join(repoDir, 'data', 'supplement')

/** The versions this supplement covers, oldest first, with the version before each. */
export const VERSIONS = JSON.parse(fs.readFileSync(path.join(toolsDir, 'versions.json'), 'utf8'))

/** Reads a required environment path or fails with a message naming it. */
export function envPath (name, fallback) {
  const v = process.env[name] ?? fallback
  if (!v) {
    console.error(`${name} is not set. See tools/supplement/README.md.`)
    process.exit(2)
  }
  return path.resolve(v)
}

/** Where jars and generated reports live. Never inside the repository. */
export function cacheDir () {
  const dir = envPath('SUPPLEMENT_CACHE')
  if (path.resolve(dir).startsWith(repoDir)) {
    console.error('SUPPLEMENT_CACHE must be outside the repository: jars are never committed.')
    process.exit(2)
  }
  return dir
}

/** The minecraft-data checkout. */
export function mcDataDir () {
  return envPath('MINECRAFT_DATA')
}

export function readJson (file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

/** Writes JSON the way minecraft-data does: two-space indent, LF, trailing newline. */
export function writeJson (file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

export function reportsDir (version) {
  return path.join(cacheDir(), version, 'generated', 'reports')
}

export function readReport (version, name) {
  return readJson(path.join(reportsDir(version), name))
}

/** The data folder of a version: minecraft-data's for versions it has, ours otherwise. */
export function versionDataDir (version) {
  const own = path.join(supplementDir, 'pc', version)
  if (fs.existsSync(path.join(own, 'version.json'))) return own
  return path.join(mcDataDir(), 'data', 'pc', version)
}

export function stripNs (id) {
  return id.startsWith('minecraft:') ? id.slice('minecraft:'.length) : id
}

/** A registry from reports/registries.json as [{id, name}] in ID order, names without namespace. */
export function registryEntries (registries, key) {
  const reg = registries[key]
  if (!reg) throw new Error(`registry ${key} missing from registries.json`)
  return Object.entries(reg.entries)
    .map(([name, e]) => ({ id: e.protocol_id, name: stripNs(name) }))
    .sort((a, b) => a.id - b.id)
}
