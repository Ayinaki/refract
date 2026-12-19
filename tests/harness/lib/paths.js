import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/** tests/harness */
export function harnessRoot () {
  return path.resolve(here, '..')
}

/** The repository root. */
export function repoRoot () {
  return path.resolve(here, '..', '..', '..')
}

/** tests/fixtures */
export function fixturesRoot () {
  return path.join(repoRoot(), 'tests', 'fixtures')
}

/** Gitignored cache for downloads and generated data: tests/harness/.cache */
export function cacheRoot () {
  return process.env.REFRACT_HARNESS_CACHE || path.join(harnessRoot(), '.cache')
}

/** $REF, the shared reference folder, if the environment names it. */
export function refRoot () {
  return process.env.REF || process.env.REFRACT_REF || null
}
