// Makes the engine's part of the packs: the recipe the plugin makes them by (engine/gen/textures.bin)
// and what the engine sends as what to a client that has one (engine/gen/looks.bin). It says what came of the
// blocks in docs/BLOCK_LOOKS.md.
//
// It reads which items and blocks each older game lacks from the engine's own mappings, and what they
// look like from Minecraft's clients, which it fetches to build/textures. `--check` needs none of them
// and only says whether something it works by has changed since it last ran. `--only 1.16.5,1.21.1` makes those
// packs alone, to try something: what it leaves in engine/gen is not to be committed.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { aims } from './aims.js'
import { chooseBlocks, dressBlocks } from './blocks.js'
import { CLIENTS, meta } from './clients.js'
import { dataFile, itemId, items, rarity, statesOf } from './data.js'
import { factsOf } from './facts.js'
import { Files, text } from './files.js'
import { NAMED, dressItems, dressWorn, staysFor } from './items.js'
import { Jar, VERSION, fetchJar, locate } from './jar.js'
import { BLOCKS } from './looks.js'
import { above, below } from './mappings.js'
import { ASKS } from './match.js'
import { Bytes, finish, plan, recipe } from './recipe.js'
import { counts, report } from './report.js'
import { faults, strangers } from './verify.js'
import { met } from './wanted.js'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const OUT = path.join(ROOT, 'build/textures')
const GEN = path.join(ROOT, 'engine/gen')
const MADE = path.join(HERE, 'made.json')
// What facts/fetch.mjs wrote.
const FACTS = path.join(OUT, 'facts')
const PAGE = path.join(ROOT, 'docs/BLOCK_LOOKS.md')
const AIMS = path.join(HERE, 'aims.json')

/** The first protocol whose models can go by how worn an item is. */
const WORN = 107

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

/** The block states a client with the pack gets as others: pairs of state IDs. */
export function blockPairs (show, clear, client) {
  // Two sources of one carrier would show one as the other.
  const shown = resolve(show)
  const cleared = strays(shown, resolve(clear), client)
  const all = [...shown, ...cleared].sort((a, b) => a[0] - b[0])
  if (new Set(all.map(p => p[0])).size !== all.length) throw new Error('a state is both shown and cleared')
  const carriers = shown.map(p => p[1])
  if (new Set(carriers).size !== carriers.length) throw new Error('two looks on one carrier')
  const freed = new Set(cleared.map(p => p[0]))
  for (const id of carriers) if (!freed.has(id)) throw new Error(`real blocks still use state ${id}`)
  return all
}

/** The items a client lacks, each with the client's name for its stand-in. */
export function missingItems (protocol, names) {
  const down = below(protocol, 'item')
  const up = above(protocol, 'item')
  return [...items.values()].filter(i => up[down[i.id]] !== i.id).map(i => ({ name: i.name, id: i.id, base: names.get(down[i.id]) }))
}

/** The items by the IDs the mappings have: before 1.13 those are the ID times 16, plus the variant. */
const nameOf = (list, protocol) => {
  const names = new Map(list.map(i => [i.id, i.name]))
  return { get: id => names.get(protocol < 393 ? id >> 4 : id) }
}

// Before 1.13 there is one spawn egg, and its data says of which mob. The mappings only have the egg, so these are the
// mobs the games up to 1.12.2 have one for, by the first protocol that has them.
const EGGS = [
  [107, 'creeper skeleton spider zombie slime ghast zombified_piglin enderman cave_spider silverfish blaze magma_cube bat witch endermite guardian shulker pig sheep cow chicken squid wolf mooshroom ocelot horse rabbit villager'],
  [210, 'polar_bear'],
  [315, 'elder_guardian wither_skeleton stray husk zombie_villager skeleton_horse zombie_horse donkey mule evoker vex vindicator llama'],
  [335, 'parrot']
].flatMap(([since, mobs]) => mobs.split(' ').map(mob => [`${mob}_spawn_egg`, since]))

/** The items a client from 1.9 to 1.13.2 lacks, each with its stand-in as an item of 26.4: [{ name, id, base }]. */
export function lackedWorn (protocol) {
  const [down, up] = [below(protocol, 'item'), above(protocol, 'item')]
  const all = [...items.values()]
  const own = new Set(EGGS.filter(([, since]) => protocol >= since).map(([egg]) => egg))
  return missingItems(protocol, new Map()).filter(i => !own.has(i.name)).map(i => ({ ...i, base: all[up[down[i.id]]].name }))
}

/** Everything about the pack for one line of clients.js. `world` is what is known of the newest version. */
export async function make (entry, world, minecraftData) {
  const newest = world.jar
  const { version, protocols, format } = entry
  const protocol = protocols.at(-1)
  const client = await fetchJar(version, OUT)
  const files = new Files(newest, client, protocol)
  files.put('pack.mcmeta', text(meta(format)))
  let looks = []
  let lacks = 0
  let bases = []
  const down = below(protocol, 'item')
  if (protocol >= WORN) {
    const list = dataFile(minecraftData, version, 'items')
    const names = nameOf(list, protocol)
    const missing = protocol >= 477 ? missingItems(protocol, names) : lackedWorn(protocol)
    lacks = missing.length
    const named = name => names.get(down[itemId(name)])
    if (protocol >= 477) looks = dressItems(files, missing, named)
    else {
      const lasts = new Map(list.map(i => [i.name, i.maxDurability ?? 0]))
      ;({ looks, bases } = dressWorn(files, missing, named, name => lasts.get(named(name)), items))
    }
  }
  const blocks = BLOCKS[version]?.(files)
  if (blocks) looks.push(...blocks.swaps.map(([name, as]) => ({ id: itemId(name), name, as })))
  const list = entry.blocks && dataFile(minecraftData, version, 'blocks')
  const chosen = entry.blocks && chooseBlocks({
    ...world,
    newest: world,
    client: { jar: client, facts: factsOf(FACTS, version, client) },
    list,
    protocol,
    down: below(protocol),
    up: above(protocol)
  })
  if (chosen) dressBlocks(files, chosen.shown)
  if (!looks.length && !chosen?.shown.length) return null
  // On 1.8 an item gets no look of its own, only its block's, and up to 1.13.2 only some do. What an older one of
  // these games lacks besides, such as 1.11's iron nugget, stays its stand-in there. All that stack go as the same sword
  // whatever their stand-in is, which on 1.11 is a gold nugget for a copper one.
  const dressed = new Set(looks.map(i => i.id))
  const worn = p => lackedWorn(p).filter(i => dressed.has(i.id)).map(i => [i.id, staysFor(i, items) ?? (items.get(i.name).stackSize > 1 || i.base)])
  const table = (p, registry) => registry === 'block_state' || protocol >= 477 ? below(p, registry) : worn(p)
  for (const registry of [...(protocol < WORN ? [] : ['item']), ...(blocks || chosen ? ['block_state'] : [])]) {
    const own = table(protocol, registry).join()
    const other = protocols.find(p => table(p, registry).join() !== own)
    if (other) throw new Error(`${other} and ${protocol} can't share a pack: their tables of ${registry}s differ`)
  }
  const pairs = chosen?.pairs ?? (blocks ? blockPairs(blocks.show, blocks.clear, below(protocol)) : [])
  return {
    version,
    protocols,
    client,
    files: files.files,
    items: looks.sort((a, b) => a.id - b.id),
    bases,
    lacks,
    list,
    chosen,
    states: runs(pairs),
    turns: chosen && protocol < ASKS ? turning(chosen, pairs, below(protocol)) : []
  }
}

// The states, as [first, count], that a client without the server's word on each dig changes by itself
// when a block beside them changes: those it gets as a block that turns and lends a state here.
function turning ({ shown, states }, pairs, down) {
  const kinds = new Set(shown.flatMap(s => s.looks).filter(l => l.carrier.turns).map(l => l.carrier.block))
  const to = new Map(pairs)
  const out = []
  for (let id = 0; id < down.length; id++) {
    if (!kinds.has(states[down[to.get(id) ?? id]]?.block)) continue
    const last = out.at(-1)
    if (last && last[0] + last[1] === id) last[1]++
    else out.push([id, 1])
  }
  return out
}

// The files of the client that `made` of files.js is made from.
const filesOf = ({ file, pictures = [] }) => [file, ...pictures.map(p => p.file)].filter(Boolean)

// The games that speak `protocols`, as `1.16.2 to 1.16.5`.
function spoken (protocols, newest, folder) {
  const all = JSON.parse(fs.readFileSync(path.join(folder, 'data/pc/common/protocolVersions.json'), 'utf8'))
  const names = all.filter(v => protocols.includes(v.version) && /^\d+(\.\d+)+$/.test(v.minecraftVersion)).sort((a, b) => a.dataVersion - b.dataVersion).map(v => v.minecraftVersion)
  return !names.length || names[0] === newest ? newest : `${names[0]} to ${newest}`
}

/** How a client with the pack tells its items apart. The numbers are those of `How` in looks.calx. */
const how = protocol => protocol < WORN ? 0 : protocol < 477 ? 3 : protocol < NAMED ? 1 : 2

/** The engine's table, as engine/textures/looks.calx reads it. */
export function table (packs, sizes) {
  const named = new Map()
  for (const { items: list, protocols } of packs) {
    for (const { id, name, as, worn } of list) {
      const known = named.get(id) ?? { key: '', title: '', rare: 0 }
      if (worn && known.worn && worn[1] !== known.worn[1]) throw new Error(`${name} is worn as ${known.worn[1]} and as ${worn[1]}`)
      if (worn) known.worn = worn
      if (how(protocols[0]) === 2) known.key = name
      if (as) {
        known.title = items.get(name).displayName
        known.rare = Math.max(known.rare, rarity(name, as))
      }
      if (known.key || known.title) named.set(id, known)
    }
  }
  const names = new Bytes().varint(named.size)
  let last = 0
  for (const [id, { key, title, rare, worn }] of [...named].sort((a, b) => a[0] - b[0])) {
    names.varint(id - last).text(key).text(title).varint(rare).varint(worn ? worn[0] : 0)
    if (worn) names.text(worn[1])
    last = id
  }
  const out = new Bytes()
  out.varint(packs.length)
  for (const [i, { protocols, items: list, bases, states, turns = [] }] of packs.entries()) {
    const one = new Bytes().varint(protocols.length)
    for (const p of protocols) one.varint(p)
    one.raw(Buffer.from(sizes[i].sha1, 'hex')).varint(sizes[i].size)
    one.varint(turns.length)
    last = 0
    for (const [first, count] of turns) { one.varint(first - last).varint(count); last = first + count }
    one.raw([how(protocols[0])])
    // The stand-ins of these items when the pack was made, as items of 26.4 where the protocols that share
    // it number them differently. A test compares them with the mappings.
    const [down, up] = [below(protocols[0], 'item'), above(protocols[0], 'item')]
    one.u32(crc32(list.reduce((b, { id }) => b.varint(how(protocols[0]) === 3 ? up[down[id]] : down[id]), new Bytes()).done()))
    one.varint(list.length)
    last = 0
    for (const { id, as, look, carried, uses } of list) {
      one.varint(id - last).varint(as ? itemId(as) + 1 : 0)
      if (how(protocols[0]) === 3) one.varint(look * 2 + (carried ? 1 : 0)).varint(uses)
      last = id
    }
    if (how(protocols[0]) === 3) {
      one.varint(bases.length)
      for (const { id, uses, looks, worn } of bases) one.varint(id).varint(uses).varint(looks).varint(worn)
    }
    one.varint(states.length)
    last = 0
    for (const [first, count, target, step] of states) {
      if (step < 0) throw new Error('a run of states goes backwards')
      one.varint(first - last).varint(count).varint(target).varint(step)
      last = first
    }
    out.varint(one.length).raw(one.done())
  }
  const head = new Bytes().raw('RFLK').raw([4])
  return head.u32(head.length + 4 + out.length).raw(out.done()).raw(names.done()).done()
}

export const embedded = (recipeSize, tableSize) => `// GENERATED by tools/textures from Minecraft's clients and the engine's mappings. Do not edit: run
// \`node tools/textures/build.js\` again.

/// The resource packs that show newer blocks and items to older clients: how the plugin makes them
/// (\`textures/recipe.calx\`), and what a client that has one gets in place of what
/// (\`textures/looks.calx\`).
module gen.looks

pub const RECIPE: [u8; ${recipeSize}] = embed("textures.bin")
pub const LOOKS: [u8; ${tableSize}] = embed("looks.bin")
`

/** What the generated files depend on, in one hash: this tool, 26.4's names and the mappings. */
export function inputs () {
  const hash = createHash('sha256')
  const own = fs.readdirSync(HERE).filter(f => f.endsWith('.js') && !f.endsWith('.test.js')).sort().map(f => path.join(HERE, f))
  const data = ['blocks.json', 'items.json', 'rarities.json'].map(f => path.join(ROOT, 'data/supplement/pc/26.4', f))
  for (const f of [...own, ...data]) hash.update(fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n'))
  return hash.digest('hex')
}

const run = (...args) => execFileSync('calx', ['run', 'pack.calx', '--', ...args], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

function write (made, packs) {
  const { bytes, packs: sizes, entries, pieces } = recipe(made)
  const looks = table(packs, sizes.length ? sizes : packs.map(() => ({ sha1: '0'.repeat(40), size: 0 })))
  fs.writeFileSync(path.join(GEN, 'textures.bin'), bytes)
  fs.writeFileSync(path.join(GEN, 'looks.bin'), looks)
  fs.writeFileSync(path.join(GEN, 'looks.calx'), embedded(bytes.length, looks.length))
  return { sizes, entries, pieces, recipe: bytes.length, table: looks.length }
}

const listed = all => `{\n${Object.entries(all).map(e => `  ${e.map(v => JSON.stringify(v)).join(': ')}`).join(',\n')}\n}\n`

async function main () {
  const { values: options } = parseArgs({ options: { check: { type: 'boolean' }, only: { type: 'string' }, 'minecraft-data': { type: 'string', default: path.join(ROOT, '../refract-ref/minecraft-data') } } })
  if (options.check) {
    if (JSON.parse(fs.readFileSync(MADE, 'utf8')).inputs !== inputs()) throw new Error('what the packs are made from has changed since they were')
    return
  }
  const newest = await fetchJar(VERSION, OUT)
  const world = { jar: newest, facts: factsOf(FACTS, VERSION, newest), often: met(newest) }
  const packs = []
  const asked = options.only?.split(',')
  for (const entry of CLIENTS.filter(c => !asked || asked.includes(c.version))) packs.push(await make(entry, world, options['minecraft-data']))
  const there = packs.filter(Boolean)
  const first = plan(newest, locate(newest, there.flatMap(p => [...p.files.values()].flatMap(filesOf))), there)
  // The files the plugin changes are made by the engine's own code, which must have the recipe for
  // them first. With those the packs can be laid out, and the engine makes them all as a check.
  write(first, there)
  const jar = path.join(OUT, `client-${VERSION}.jar`)
  const changed = path.join(OUT, 'changed')
  fs.rmSync(changed, { recursive: true, force: true })
  fs.mkdirSync(changed, { recursive: true })
  run('changed', jar, changed)
  const second = finish(first, first.made.map((_, i) => fs.readFileSync(path.join(changed, String(i)))))
  const done = write(second, there)
  const said = new Map([...run('packs', jar, OUT).matchAll(/^(\d+) ([0-9a-f]{40}) (\d+)$/gm)].map(m => [Number(m[1]), m[2]]))
  const versions = there.map((p, i) => {
    const { sha1, size, files } = done.sizes[i]
    if (said.get(p.protocols[0]) !== sha1) throw new Error(`the engine makes another pack for ${p.version}: ${said.get(p.protocols[0])}, not ${sha1}`)
    return { version: p.version, protocols: p.protocols, missingItems: p.lacks, items: p.items.length, states: p.states.reduce((n, r) => n + r[1], 0), files, size, sha1, ...(p.chosen && { blocks: counts(p.chosen) }) }
  })
  const wrong = there.flatMap((p, i) => {
    const zip = new Jar(p.version, '', fs.readFileSync(path.join(OUT, `${done.sizes[i].sha1}.zip`)))
    const seen = p.chosen ? strangers(zip, p.client, newest, p.chosen.shown, p.list) : []
    // From 1.21.2 an item names a model of its own, so looks for items alone change nothing the game has.
    const hides = p.protocols[0] >= NAMED && !p.states.length ? [...zip.files.keys()].filter(f => f.startsWith('assets/') && p.client.files.has(f)) : []
    return [...faults(zip, p.client, p.protocols[0]), ...seen, ...hides.map(f => `${f} is the game's own`)].map(f => `${p.version}: ${f}`)
  })
  if (wrong.length) throw new Error(`${wrong.length} faults in the packs:\n${wrong.slice(0, 40).join('\n')}`)
  const { parts, files } = first.where
  if (!asked) fs.writeFileSync(PAGE, report(there.filter(p => p.chosen).map(p => ({ versions: spoken(p.protocols, p.version, options['minecraft-data']), chosen: p.chosen }))))
  if (!asked) fs.writeFileSync(AIMS, listed(aims(world.facts, new Set(there.flatMap(p => p.chosen?.shown ?? []).filter(s => s.looks.some(l => !l.carrier.only)).map(s => s.block.name)))))
  if (!asked) fs.writeFileSync(MADE, `{
  "inputs": ${JSON.stringify(inputs())},
  "version": ${JSON.stringify(VERSION)},
  "fetched": ${JSON.stringify({ parts: parts.length, bytes: parts.reduce((n, p) => n + p.to - p.from, 0), files: files.length, used: files.reduce((n, f) => n + f.packed, 0) })},
  "pieces": ${JSON.stringify(done.pieces)},
  "changed": ${first.made.length},
  "packs": [
${versions.map(v => `    ${JSON.stringify(v)}`).join(',\n')}
  ]
}
`)
  for (const v of versions) console.log(`${v.version}: ${v.items} of ${v.missingItems} items, ${v.files} files, ${v.size} bytes`)
  console.log(`${files.length} files in ${parts.length} parts, ${parts.reduce((n, p) => n + p.to - p.from, 0)} bytes to fetch; ${done.entries} entries; recipe ${done.recipe}, table ${done.table}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error(`${e.stack}\nRun node tools/textures/build.js`)
    process.exit(1)
  })
}
