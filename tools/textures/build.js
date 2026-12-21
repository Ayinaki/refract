// Makes the engine's part of the packs from looks.js: the table of looks (engine/gen/looks.calx) and
// the recipe the plugin makes the packs by (engine/gen/textures.bin).
//
// The packs' SHA-1s are in the table, so making it needs the packs themselves: Minecraft's client is
// fetched to build/textures, and pack.calx, the engine's own code, makes them there. `--check` writes
// nothing, needs no client and fails if anything isn't what it would write.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { itemId, items, statesOf } from './data.js'
import { fetchJar, locate } from './jar.js'
import { PACKS, modelNumber } from './looks.js'
import { below } from './mappings.js'
import { recipe, texturesOf } from './recipe.js'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const OUT = path.join(ROOT, 'build/textures')
const TABLE = path.join(ROOT, 'engine/gen/looks.calx')
const RECIPE = path.join(ROOT, 'engine/gen/textures.bin')
const JAR = path.join(HERE, 'jar.json')

/** Pairs of state IDs for `pairs` of looks.js, in order and without those that change nothing. */
export function resolve (pairs) {
  const map = new Map()
  for (const [[from, having], [to, wanted]] of pairs) {
    for (const [id, props] of statesOf(from, having)) {
      const kept = from === to ? { ...props, ...wanted } : wanted
      const found = statesOf(to, kept)
      if (found.length !== 1) throw new Error(`${to} ${JSON.stringify(kept)} is ${found.length} states`)
      if (found[0][0] === id) continue
      if (map.has(id)) throw new Error(`${from} ${JSON.stringify(props)} is sent as two states`)
      map.set(id, found[0][0])
    }
  }
  return [...map].sort((a, b) => a[0] - b[0])
}

/** [first, count, target, step]: `count` states from `first` go to `target`, `target + step`... */
export function runs (pairs) {
  const out = []
  for (const [from, to] of pairs) {
    const last = out.at(-1)
    if (last && from === last[0] + last[1]) {
      const step = to - (last[2] + (last[1] - 1) * last[3])
      if ((last[1] === 1 && (step === 0 || step === 1)) || (last[1] > 1 && step === last[3])) {
        last[1]++
        last[3] = step
        continue
      }
    }
    out.push([from, 1, to, 0])
  }
  return out
}

// `cleared` with the states added that only end up on a carrier on their way down: 1.8 has no pale
// oak, so a pale oak sapling about to grow is sent as an oak one about to grow.
function strays (shown, cleared, client) {
  const twin = new Map(cleared)
  const out = new Map(cleared)
  const sources = new Set(shown.map(p => p[0]))
  const taken = new Map(shown.map(([, carrier]) => [client[carrier], twin.get(carrier)]))
  for (const [id, end] of client.entries()) {
    if (taken.has(end) && !sources.has(id) && !out.has(id)) out.set(id, taken.get(end))
  }
  return [...out].sort((a, b) => a[0] - b[0])
}

/** What the engine's table says of each pack, all but its SHA-1. */
export function check (packs = PACKS) {
  return packs.map(pack => {
    // Two sources of one carrier would show one as the other.
    const shown = resolve(pack.show)
    const cleared = strays(shown, resolve(pack.clear), below(pack.protocol))
    const all = [...shown, ...cleared].sort((a, b) => a[0] - b[0])
    if (new Set(all.map(p => p[0])).size !== all.length) throw new Error(`${pack.protocol}: a state is both shown and cleared`)
    const carriers = shown.map(p => p[1])
    if (new Set(carriers).size !== carriers.length) throw new Error(`${pack.protocol}: two looks on one carrier`)
    const freed = new Set(cleared.map(p => p[0]))
    for (const id of carriers) if (!freed.has(id)) throw new Error(`${pack.protocol}: real blocks still use state ${id}`)
    return {
      protocol: pack.protocol,
      runs: runs(all),
      swaps: pack.swaps.map(([from, to]) => [itemId(from), itemId(to), items.get(from).displayName]).sort((a, b) => a[0] - b[0]),
      models: pack.models.map(itemId).sort((a, b) => a - b)
    }
  })
}

// A function that gives a list for each protocol, wrapped at 100 columns as `calx fmt` leaves it.
function lists (name, type, packs, valuesOfPack) {
  let out = `pub fn ${name}(protocol: i32) -> List<${type}> {\n`
  for (const p of packs) {
    const values = valuesOfPack(p)
    if (!values.length) continue
    out += `    if protocol == ${p.protocol} {\n`
    if (values.join(', ').length < 80) {
      out += `        return [${values.join(', ')}]\n    }\n`
      continue
    }
    out += '        return [\n'
    let line = '           '
    for (const v of values) {
      if (line.length + v.length + 2 > 100) { out += `${line}\n`; line = '           ' }
      line += ` ${v},`
    }
    out += `${line}\n        ]\n    }\n`
  }
  return `${out}    return []\n}\n`
}

export function table (packs, hashes) {
  return `// GENERATED by tools/textures from its looks.js and data/supplement. Do not edit: change looks.js
// and run \`node tools/textures/build.js\` again.

/// The resource packs that show newer blocks and items to older clients: each pack's SHA-1, and
/// what a client that has it gets in place of what. IDs are 26.4's.
module gen.looks

/// The recipe the packs are made by (textures/recipe.calx).
pub const RECIPE: [u8; ${hashes.size}] = embed("textures.bin")

/// The model number of an item is this plus its ID.
pub const MODEL_BASE: i32 = ${modelNumber(0)}

/// The protocols with a pack of their own.
pub const PACKS: [i32; ${packs.length}] = [${packs.map(p => p.protocol).join(', ')}]

/// The SHA-1 of the pack for clients of \`protocol\`, or none. The pack's file is named after it.
pub fn pack(protocol: i32) -> str? {
    return match protocol {
${packs.map(p => `        ${p.protocol} => some("${hashes.packs[p.protocol]}"),\n`).join('')}        _ => none,
    }
}

/// Block states to send as others, as (first, count, target, step): \`count\` states from \`first\` on
/// go to \`target\`, \`target + step\` and so on.
${lists('states', '(i32, i32, i32, i32)', packs, p => p.runs.map(r => `(${r.join(', ')})`))}
/// Items to send as others, as (item, the one it is sent as, its English name).
${lists('swaps', '(i32, i32, str)', packs, p => p.swaps.map(([a, b, n]) => `(${a}, ${b}, ${JSON.stringify(n)})`))}
/// Items that get a model number.
${lists('models', 'i32', packs, p => p.models.map(String))}`
}

// What `--check` can't make again: where the textures lie, and the SHA-1s of the packs a recipe gives.
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

/** What the files of the repository should be, from jar.json, as `--check` sees it. */
export function expected () {
  const jar = JSON.parse(fs.readFileSync(JAR, 'utf8'))
  const wanted = texturesOf(PACKS).sort()
  if (jar.files.map(f => f.name).sort().join() !== wanted.join()) throw new Error('jar.json has other textures than looks.js names')
  const bytes = recipe(jar, PACKS)
  if (digest(bytes) !== jar.recipe) throw new Error('the packs have changed since their SHA-1s were taken')
  return { recipe: bytes, table: table(check(), { size: bytes.length, packs: jar.packs }) }
}

const line = o => JSON.stringify(o)
const list = l => `[\n${l.map(o => `    ${line(o)}`).join(',\n')}\n  ]`
const jarText = jar => `{
  "version": ${line(jar.version)},
  "url": ${line(jar.url)},
  "parts": ${list(jar.parts)},
  "files": ${list(jar.files)},
  "recipe": ${line(jar.recipe)},
  "packs": ${line(jar.packs)}
}
`

async function main () {
  const { values: options } = parseArgs({ options: { check: { type: 'boolean' } } })
  if (options.check) {
    const want = expected()
    const same = fs.readFileSync(TABLE, 'utf8').replaceAll('\r\n', '\n') === want.table && fs.readFileSync(RECIPE).equals(want.recipe)
    if (!same) throw new Error('engine/gen/looks.calx or textures.bin is out of date')
    return
  }
  const packs = check()
  const client = await fetchJar(OUT)
  const jar = locate(client, texturesOf(PACKS))
  const bytes = recipe(jar, PACKS)
  fs.writeFileSync(RECIPE, bytes)
  // The engine must compile before pack.calx can make the packs, so the table goes first, with the
  // SHA-1s still to come.
  jar.recipe = digest(bytes)
  jar.packs = Object.fromEntries(packs.map(p => [p.protocol, '0'.repeat(40)]))
  const write = () => fs.writeFileSync(TABLE, table(packs, { size: bytes.length, packs: jar.packs }))
  write()
  const said = execFileSync('calx', ['run', 'pack.calx', '--', path.join(OUT, `client-${jar.version}.jar`), OUT], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  for (const [, protocol, hash, size] of said.matchAll(/^(\d+) ([0-9a-f]{40}) (\d+)$/gm)) {
    jar.packs[protocol] = hash
    console.log(`${protocol}: ${hash}.zip, ${size} bytes`)
  }
  if (Object.values(jar.packs).some(h => /^0+$/.test(h))) throw new Error('pack.calx made no pack for a protocol')
  write()
  fs.writeFileSync(JAR, jarText(jar))
  console.log(`${jar.files.length} textures in ${jar.parts.length} parts, ${jar.parts.reduce((n, p) => n + p.to - p.from, 0)} bytes to fetch`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error(`${e.message}\nRun node tools/textures/build.js`)
    process.exit(1)
  })
}
