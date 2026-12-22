// Which versions of the game a change can reach, so that only those have to be played. Reads the changed files from its
// standard input, one a line, and prints the versions as `versions` of real-client.yml takes them: a list, `all` or `none`.
//
//   git diff --name-only origin/main... | node .github/scripts/reached.mjs
//
// A client is served by every step from its own protocol up to the server's, so what is in steps/s765_766 reaches 765 and all
// older ones. But steps use each other's code, so this follows the imports to every file that uses a changed one, and
// the newest step among them counts. A file that anything else uses reaches all. So does one this can't judge.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const isTest = (file) => /_test\.calx$|\/test\//.test(file)
/** The newest protocol the step a file is in serves, or null. */
const servedBy = (file) => { const step = /^engine\/steps\/s0*(\d+)_\d+\//.exec(file); return step ? Number(step[1]) : null }
// It names every step to look one up by its number, and uses none.
const LISTS_THEM = 'engine/steps/all.calx'

/** `{ <file>: [<files it uses>] }` for the Calx files in `sources`, `{ <file>: <text> }`. Throws at an import it can't follow. */
export function uses (sources) {
  const own = new Set(Object.keys(sources).filter(f => f.startsWith('engine/')).map(f => f.split('/')[1].replace(/\.calx$/, '')))
  const graph = {}
  for (const [file, text] of Object.entries(sources)) {
    graph[file] = []
    for (const [, name] of text.matchAll(/^\s*(?:pub\s+)?import\s+([\w.]+)/gm)) {
      const parts = name.replace(/\.$/, '').split('.')
      const fromEngine = parts[0] === 'refract'
      const roots = fromEngine ? ['engine'] : [file.split('/')[0]]
      const rest = fromEngine ? parts.slice(1) : parts
      let found = null
      // A name after the module's own may be one thing in it.
      for (let n = rest.length; n && !found; n--) found = roots.map(r => `${r}/${rest.slice(0, n).join('/')}.calx`).find(f => f in sources)
      if (found) graph[file].push(found)
      else if (fromEngine ? rest.length : file.startsWith('engine/') && own.has(parts[0])) throw new Error(`${file} imports ${name}, which is no file`)
    }
  }
  return graph
}

/** The newest protocol that `changed` files can reach: a number, Infinity for all and 0 for none. */
export function reach (changed, sources) {
  const matter = changed.filter(f => /^(engine|plugin)\//.test(f) && !f.endsWith('.md') && !isTest(f))
  if (!matter.length) return 0
  const users = {}
  for (const [file, used] of Object.entries(uses(sources))) {
    if (isTest(file) || file === LISTS_THEM) continue
    for (const one of used) (users[one] ??= []).push(file)
  }
  const seen = new Set(matter)
  for (const file of seen) for (const user of users[file] ?? []) seen.add(user)
  return Math.max(...[...seen].map(file => servedBy(file) ?? Infinity))
}

/** Every Calx file of the plugin under `root`. */
function read (root) {
  const files = ['engine', 'plugin'].flatMap(dir => fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.calx')).map(e => path.relative(root, path.join(e.parentPath, e.name)).replaceAll('\\', '/')))
  return Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]))
}

/** The newest release of each protocol, oldest first, from the table in versions.js: `[[47, '1.8.9'], ...]`. */
export function releases (table) {
  return [...table.matchAll(/^ {2}\[(\d+), \[.*'([\d.]+)'\]\],?\r?$/gm)].map(([, protocol, version]) => [Number(protocol), version]).sort((a, b) => a[0] - b[0])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Where the plugin's sources are, when they aren't the ones beside this script.
  const root = process.argv[2] ?? path.join(import.meta.dirname, '..', '..')
  const changed = fs.readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean)
  const all = releases(fs.readFileSync(path.join(import.meta.dirname, '../../tests/harness/lib/versions.js'), 'utf8'))
  const newest = reach(changed, read(root))
  const played = all.filter(([protocol]) => protocol <= newest).map(([, version]) => version)
  process.stderr.write(`${changed.length} changed files reach ${played.length} of ${all.length} versions\n`)
  process.stdout.write(`${!played.length ? 'none' : played.length === all.length ? 'all' : played.join(',')}\n`)
}
