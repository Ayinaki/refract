// Builds the registry files of data/supplement/pc/<version>/ in minecraft-data's formats from
// Mojang's data reports (fetch.mjs) and the facts Extract.java reads from the jar (extract.mjs).
//
//     SUPPLEMENT_CACHE=<dir> MINECRAFT_DATA=<minecraft-data checkout> node tools/supplement/build.mjs [version...]
//     ... node tools/supplement/build.mjs --check <version> [out-dir]
//
// With --check it builds a version minecraft-data already has (such as 26.1) into a scratch
// folder and compares every file and field with minecraft-data's. That is how each field's rule
// below was checked, and how minecraft-data's own data for that version was checked against the
// reports.
//
// Every field is either derived from the reports and facts, or, where no rule reproduces
// minecraft-data, carried over by name from the previous version and derived only for entries
// the previous version lacks. CARRIED lists which; materials.json is carried whole, its item IDs
// remapped by name.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  VERSIONS, cacheDir, mcDataDir, readJson, writeJson, readReport, registryEntries, stripNs,
  supplementDir, versionDataDir
} from './lib/common.mjs'

/** Fields kept from the previous version for entries it has, because no rule reproduces them. */
export const CARRIED = {
  blocks: ['material', 'drops'],
  biomes: ['category']
}

function context (version) {
  const dir = path.join(cacheDir(), version)
  const gen = path.join(dir, 'generated')
  const registries = readReport(version, 'registries.json')
  const lang = readJson(path.join(dir, 'en_us.json'))
  const facts = readJson(path.join(dir, 'facts.json'))
  const data = p => readJson(path.join(gen, 'data', 'minecraft', p))
  const dataList = p => {
    const d = path.join(gen, 'data', 'minecraft', p)
    return fs.readdirSync(d).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort()
  }
  const tag = (kind, name, seen = new Set()) => {
    // A tag's entries, with nested tags expanded, names without namespace.
    if (seen.has(name)) return []
    seen.add(name)
    const f = path.join(gen, 'data', 'minecraft', 'tags', kind, name + '.json')
    if (!fs.existsSync(f)) return []
    const out = []
    for (const v of readJson(f).values) {
      const id = typeof v === 'string' ? v : v.id
      if (id.startsWith('#')) out.push(...tag(kind, stripNs(id.slice(1)), seen))
      else out.push(stripNs(id))
    }
    return out
  }
  const components = name => {
    const f = path.join(gen, 'reports', 'minecraft', 'components', 'item', name + '.json')
    return fs.existsSync(f) ? readJson(f).components : {}
  }
  return { version, dir, gen, registries, lang, facts, data, dataList, tag, components, blocksReport: readReport(version, 'blocks.json') }
}

function display (ctx, key, name) {
  const v = ctx.lang[key]
  if (v === undefined) throw new Error(`${ctx.version}: no English name for ${key}`)
  return v
}

/** An item's English name: its own translation key if it has one, else its item_name component. */
function itemName (ctx, name, c) {
  for (const k of ['item.minecraft.' + name + '.new', 'item.minecraft.' + name, 'block.minecraft.' + name]) if (ctx.lang[k] !== undefined) return ctx.lang[k]
  const n = c['minecraft:item_name']
  const key = typeof n === 'object' && n.translate ? n.translate : null
  if (key) return display(ctx, key)
  if (typeof n === 'string') return n
  throw new Error(`${ctx.version}: no item_name for ${name}`)
}

/**
 * minecraft-data's names for a registry's entries in the previous version, by registry name: the
 * entry with the same ID in the previous version's file and registry. Where minecraft-data keeps an
 * old name (BadLuck for unluck), the new version keeps it too.
 */
function continuedNames (prevVersion, file, registry) {
  const out = new Map()
  if (!prevVersion) return out
  const reg = registryEntries(readReport(prevVersion, 'registries.json'), registry)
  const byId = new Map(readJson(path.join(versionDataDir(prevVersion), file + '.json')).map(e => [e.id, e.name]))
  for (const { id, name } of reg) if (byId.has(id)) out.set(name, byId.get(id))
  return out
}

/** minecraft-data's previous-version entries by name, for carried fields. */
function previous (prevVersion, file) {
  if (!prevVersion) return new Map()
  const f = path.join(versionDataDir(prevVersion), file + '.json')
  if (!fs.existsSync(f)) return new Map()
  return new Map(readJson(f).map(e => [e.name, e]))
}

function carry (out, prev, fields, derived) {
  for (const k of fields) {
    if (prev && k in prev) out[k] = prev[k]
    else if (derived[k] !== undefined) out[k] = derived[k]
  }
}

// ---- blocks ------------------------------------------------------------------------------------

function blockStates (props) {
  if (!props) return []
  return Object.entries(props).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, values]) => {
    if (values.length === 2 && values[0] === 'true' && values[1] === 'false') return { name, type: 'bool', num_values: 2 }
    if (values.every(v => /^\d+$/.test(v))) return { name, type: 'int', num_values: values.length, values }
    return { name, type: 'enum', num_values: values.length, values }
  })
}

/**
 * The items a block drops when broken by hand with no enchantment, the way minecraft-data lists
 * them: conditions on the tool, on chance and on enchantments fail, survives_explosion holds, and
 * block_state_property is tested against the block's default state. Of alternatives, the first
 * that passes.
 */
function lootItems (ctx, table, defaultProps) {
  const f = path.join(ctx.gen, 'data', 'minecraft', 'loot_table', table + '.json')
  if (!fs.existsSync(f)) return []
  const passes = conds => (conds ?? []).every(c => {
    const kind = stripNs(c.condition)
    if (kind === 'survives_explosion') return true
    if (kind === 'block_state_property') {
      return Object.entries(c.properties ?? {}).every(([k, v]) => typeof v === 'string' ? defaultProps[k] === v : false)
    }
    if (kind === 'inverted') return !passes([c.term])
    if (kind === 'all_of') return passes(c.terms)
    if (kind === 'any_of') return (c.terms ?? []).some(t => passes([t]))
    return false
  })
  // An entry's items, or null if its conditions fail.
  const entry = e => {
    if (!passes(e.conditions)) return null
    const kind = stripNs(e.type)
    if (kind === 'item') return [stripNs(e.name)]
    if (kind === 'alternatives') {
      for (const c of e.children ?? []) {
        const r = entry(c)
        if (r) return r
      }
      return null
    }
    if (kind === 'group' || kind === 'sequence') return (e.children ?? []).flatMap(c => entry(c) ?? [])
    return []
  }
  const out = []
  for (const pool of readJson(f).pools ?? []) {
    if (!passes(pool.conditions)) continue
    for (const e of pool.entries ?? []) out.push(...(entry(e) ?? []))
  }
  return [...new Set(out)]
}

/** The material rule: the block's tool tags, the way minecraft-data names them. */
function material (ctx, name, tags) {
  const parts = []
  for (const [members, label] of tags) if (members.has(name)) parts.push(label)
  return parts.length ? parts.join(';') : 'default'
}

function buildBlocks (ctx, prevVersion) {
  const prev = previous(prevVersion, 'blocks')
  const prevItemNames = new Map([...previous(prevVersion, 'items').values()].map(i => [i.id, i.name]))
  const items = new Map(registryEntries(ctx.registries, 'minecraft:item').map(e => [e.name, e.id]))
  const facts = new Map(ctx.facts.blocks.map(b => [b.name, b]))
  const toolTags = [['mineable/axe', 'mineable/axe'], ['mineable/hoe', 'mineable/hoe'], ['mineable/pickaxe', 'mineable/pickaxe'], ['mineable/shovel', 'mineable/shovel']]
    .map(([t, l]) => [new Set(ctx.tag('block', t)), l])
  return registryEntries(ctx.registries, 'minecraft:block').map(({ id, name }) => {
    const rep = ctx.blocksReport['minecraft:' + name]
    const f = facts.get(name)
    const ids = rep.states.map(s => s.id)
    const def = rep.states.find(s => s.default).id
    const itemName = f.item
    const stack = itemName === 'air' ? 64 : (ctx.components(itemName)['minecraft:max_stack_size'] ?? 64)
    const derived = {
      material: material(ctx, name, toolTags)
    }
    const out = {
      id,
      name,
      displayName: display(ctx, f.description),
      hardness: f.hardness,
      resistance: f.resistance,
      stackSize: stack,
      diggable: f.hardness >= 0 && !['air', 'cave_air', 'void_air'].includes(name),
      material: undefined,
      transparent: !f.can_occlude,
      emitLight: f.light_emission,
      filterLight: f.light_dampening,
      defaultState: def,
      minStateId: Math.min(...ids),
      maxStateId: Math.max(...ids),
      states: blockStates(rep.properties)
    }
    carry(out, prev.get(name), ['material'], derived)
    if (f.requires_tool) out.harvestTools = Object.fromEntries(f.correct_tools.map(i => [String(i), true]))
    // Drops are item IDs, so carried drops are remapped by item name. A new block's loot table is
    // the one the block names, which is not always blocks/<name>: wall signs borrow the sign's.
    const prevDrops = prev.get(name)?.drops
    out.drops = prevDrops
      ? prevDrops.map(i => items.get(prevItemNames.get(i)))
      : f.loot_table === null
        ? []
        : lootItems(ctx, f.loot_table, rep.states.find(s => s.default).properties ?? {}).map(n => items.get(n)).filter(x => x !== undefined)
    if (out.drops.some(x => x === undefined)) throw new Error(`${ctx.version}: a drop of ${name} is gone`)
    out.boundingBox = f.collision_empty ? 'empty' : 'block'
    return out
  })
}

// ---- items -------------------------------------------------------------------------------------

function buildItems (ctx) {
  // An item's enchant categories are the enchantable tags of the enchantments that can go on it,
  // each once, in the order the enchantments come in (by name).
  const order = []
  for (const name of ctx.dataList('enchantment')) {
    const t = ctx.data('enchantment/' + name + '.json').supported_items
    const cat = typeof t === 'string' && t.startsWith('#minecraft:enchantable/') ? t.slice('#minecraft:enchantable/'.length) : null
    if (cat && !order.includes(cat)) order.push(cat)
  }
  const tags = order.map(t => [t, new Set(ctx.tag('item', 'enchantable/' + t))])
  const itemIds = new Map(registryEntries(ctx.registries, 'minecraft:item').map(e => [e.name, e.id]))
  return registryEntries(ctx.registries, 'minecraft:item').map(({ id, name }) => {
    const c = ctx.components(name)
    const out = { id, name, displayName: itemName(ctx, name, c), stackSize: c['minecraft:max_stack_size'] ?? 64 }
    const cats = tags.filter(([, s]) => s.has(name)).map(([t]) => t)
    if (cats.length) out.enchantCategories = cats
    const repair = c['minecraft:repairable']?.items
    if (repair !== undefined) {
      const list = typeof repair === 'string'
        ? (repair.startsWith('#') ? ctx.tag('item', stripNs(repair.slice(1))) : [stripNs(repair)])
        : repair.map(stripNs)
      out.repairWith = [...new Set(list)].sort((a, b) => itemIds.get(a) - itemIds.get(b))
    }
    if (c['minecraft:max_damage'] !== undefined) out.maxDurability = c['minecraft:max_damage']
    return out
  })
}

// ---- entities ----------------------------------------------------------------------------------

/**
 * minecraft-data's metadata key for a data field name: `DATA_` and `ID_` dropped wherever they
 * start a word, and a final `_ID`. DATA_SHARED_FLAGS_ID is shared_flags, DATA_ID_HURT hurt,
 * DATA_VILLAGER_DATA villager_data and DATA_VILLAGER_DATA_FINALIZED villager_finalized.
 */
export function metadataKey (field) {
  return field.replace(/(^|_)DATA_/g, '$1').replace(/(^|_)ID_/g, '$1').replace(/_ID$/, '').toLowerCase()
}

function entityType (f) {
  const has = c => f.classes.some(x => x.endsWith('.' + c)) || f.interfaces.some(x => x.endsWith('.' + c))
  if (has('Player')) return 'player'
  if (has('Projectile')) return 'projectile'
  if (has('Animal')) return 'animal'
  if (has('Monster')) return 'hostile'
  if (has('WaterAnimal') || has('AbstractFish')) return 'water_creature'
  if (has('AmbientCreature')) return 'ambient'
  if (has('AgeableMob')) return 'passive'
  if (has('Mob')) return 'mob'
  if (has('LivingEntity')) return 'living'
  return 'other'
}

/** minecraft-data's entity category: by the package the entity's class is in. */
function entityCategory (f) {
  const pkg = f.classes[0].split('.')[4]
  return { vehicle: 'Vehicles', animal: 'Passive mobs', decoration: 'Immobile', projectile: 'Projectiles', monster: 'Hostile mobs', boss: 'Hostile mobs' }[pkg] ?? 'UNKNOWN'
}

function buildEntities (ctx) {
  return ctx.facts.entities.map(f => {
    const out = {
      id: f.id,
      internalId: f.id,
      name: f.name,
      displayName: display(ctx, f.description),
      width: f.width,
      height: f.height,
      type: entityType(f),
      category: entityCategory(f),
      metadataKeys: f.data.map(metadataKey)
    }
    return out
  })
}

// ---- simple registries -------------------------------------------------------------------------

/** A number as Java prints the float nearest it: the shortest decimal that reads back as that float. */
function float32 (x) {
  const f = Math.fround(x)
  for (let p = 1; p <= 9; p++) {
    const d = Number(f.toPrecision(p))
    if (Math.fround(d) === f) return d
  }
  return f
}

const pascal = s => s.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join('')
const camel = s => { const p = pascal(s); return p[0].toLowerCase() + p.slice(1) }

function buildEffects (ctx, prevVersion) {
  const names = continuedNames(prevVersion, 'effects', 'minecraft:mob_effect')
  return ctx.facts.effects.map(e => ({
    id: e.id,
    name: names.get(e.name) ?? pascal(e.name),
    displayName: display(ctx, e.description),
    type: e.category === 'BENEFICIAL' ? 'good' : 'bad'
  }))
}

function buildParticles (ctx) {
  return registryEntries(ctx.registries, 'minecraft:particle_type').map(({ id, name }) => ({ id, name }))
}

function buildSounds (ctx) {
  // minecraft-data numbers sounds from 1: the protocol sends a sound event's ID plus one, zero
  // meaning an inline event.
  return registryEntries(ctx.registries, 'minecraft:sound_event').map(({ id, name }) => ({ id: id + 1, name }))
}

function buildAttributes (ctx) {
  return ctx.facts.attributes.map(a => ({ name: camel(a.name), resource: 'minecraft:' + a.name, min: a.min, max: a.max, default: a.default }))
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

function buildInstruments (ctx) {
  const values = ctx.blocksReport['minecraft:note_block'].properties.instrument
  return values.map((name, id) => ({ id, name }))
}

// ---- data-driven registries --------------------------------------------------------------------

function buildBiomes (ctx, prevVersion) {
  const prev = previous(prevVersion, 'biomes')
  const dims = [['overworld', 'is_overworld'], ['nether', 'is_nether'], ['end', 'is_end']]
    .map(([d, t]) => [d, new Set(ctx.tag('worldgen/biome', t))])
  return ctx.dataList('worldgen/biome').map((name, id) => {
    const b = ctx.data('worldgen/biome/' + name + '.json')
    const sky = b.attributes?.['minecraft:visual/sky_color']
    const out = {
      id,
      name,
      category: undefined,
      temperature: b.temperature,
      has_precipitation: b.has_precipitation,
      dimension: dims.find(([, s]) => s.has(name))?.[0] ?? 'overworld',
      displayName: display(ctx, 'biome.minecraft.' + name),
      color: typeof sky === 'string' ? parseInt(sky.slice(1), 16) : (typeof sky === 'number' ? sky : 0)
    }
    carry(out, prev.get(name), CARRIED.biomes, { category: 'none' })
    return out
  })
}

function buildEnchantments (ctx) {
  const exclusive = e => {
    const s = e.exclusive_set
    if (!s) return []
    const list = typeof s === 'string' ? (s.startsWith('#') ? ctx.tag('enchantment', stripNs(s.slice(1))) : [stripNs(s)]) : s.map(stripNs)
    return list
  }
  // Exclusion goes both ways: minecraft-data lists a pair on both enchantments.
  const all = ctx.dataList('enchantment')
  const excludes = new Map(all.map(n => [n, new Set()]))
  for (const n of all) {
    for (const x of exclusive(ctx.data('enchantment/' + n + '.json'))) {
      if (x === n) continue
      excludes.get(n).add(x)
      excludes.get(x)?.add(n)
    }
  }
  return all.map((name, id) => {
    const e = ctx.data('enchantment/' + name + '.json')
    const tags = n => new Set(ctx.tag('enchantment', n))
    const derived = {
      minCost: { a: e.min_cost.per_level_above_first, b: e.min_cost.base - e.min_cost.per_level_above_first },
      maxCost: { a: e.max_cost.per_level_above_first, b: e.max_cost.base - e.max_cost.per_level_above_first },
      treasureOnly: tags('treasure').has(name),
      curse: tags('curse').has(name),
      category: stripNs((e.supported_items ?? '').replace(/^#/, '').replace(/^minecraft:enchantable\//, '')),
      weight: e.weight,
      tradeable: tags('tradeable').has(name),
      discoverable: tags('on_random_loot').has(name)
    }
    const out = {
      id,
      name,
      displayName: display(ctx, 'enchantment.minecraft.' + name),
      maxLevel: e.max_level,
      minCost: undefined,
      maxCost: undefined,
      treasureOnly: undefined,
      curse: undefined,
      exclude: [...excludes.get(name)].sort(),
      category: undefined,
      weight: undefined,
      tradeable: undefined,
      discoverable: undefined
    }
    // minecraft-data's costs have been {"a": per level, "b": 1} or similar since 1.21.8, which
    // no longer follows the data pack; these follow it as minecraft-data did up to 1.21.4: the
    // cost at level L is a * L + b.
    Object.assign(out, derived)
    return out
  })
}

function buildFoods (ctx) {
  const out = []
  for (const { id, name } of registryEntries(ctx.registries, 'minecraft:item')) {
    const c = ctx.components(name)
    const food = c['minecraft:food']
    if (!food) continue
    out.push({
      id,
      name,
      stackSize: c['minecraft:max_stack_size'] ?? 64,
      displayName: itemName(ctx, name, c),
      foodPoints: food.nutrition,
      saturation: food.saturation,
      effectiveQuality: float32(food.nutrition + Math.fround(food.saturation)),
      saturationRatio: float32(food.saturation / food.nutrition)
    })
  }
  return out
}

/** The items whose name has another colour than white, and which. minecraft-data has no such file. */
function buildRarities (ctx) {
  return registryEntries(ctx.registries, 'minecraft:item')
    .map(({ id, name }) => ({ id, name, rarity: ctx.components(name)['minecraft:rarity'] ?? 'common' }))
    .filter(i => i.rarity !== 'common')
}

/** materials.json keys tool items by ID: carried from the previous version with IDs remapped by name. */
function buildMaterials (ctx, prevVersion) {
  const prevDir = versionDataDir(prevVersion)
  const prevItems = new Map(readJson(path.join(prevDir, 'items.json')).map(i => [i.id, i.name]))
  const items = new Map(registryEntries(ctx.registries, 'minecraft:item').map(e => [e.name, e.id]))
  const mats = readJson(path.join(prevDir, 'materials.json'))
  const out = {}
  for (const [m, tools] of Object.entries(mats)) {
    out[m] = {}
    for (const [id, speed] of Object.entries(tools)) {
      const n = prevItems.get(Number(id))
      if (!items.has(n)) throw new Error(`materials: ${n} is gone in ${ctx.version}`)
      out[m][String(items.get(n))] = speed
    }
  }
  return out
}

export const BUILDERS = {
  blocks: buildBlocks,
  items: buildItems,
  entities: buildEntities,
  effects: buildEffects,
  particles: buildParticles,
  sounds: buildSounds,
  attributes: buildAttributes,
  instruments: buildInstruments,
  biomes: buildBiomes,
  enchantments: buildEnchantments,
  foods: buildFoods,
  rarities: buildRarities,
  materials: buildMaterials
}

export function buildVersion (v, outDir) {
  const ctx = context(v.version)
  if (ctx.facts.protocol !== v.protocol) throw new Error(`${v.version}: the jar says protocol ${ctx.facts.protocol}, versions.json ${v.protocol}`)
  for (const [file, build] of Object.entries(BUILDERS)) {
    writeJson(path.join(outDir, file + '.json'), build(ctx, v.previous))
  }
  writeJson(path.join(outDir, 'version.json'), {
    version: v.protocol,
    minecraftVersion: v.version,
    majorVersion: v.majorVersion,
    releaseType: 'release'
  })
}

// ---- check against minecraft-data -------------------------------------------------------------

function compare (file, mine, theirs) {
  const lines = []
  if (!Array.isArray(theirs)) {
    const same = JSON.stringify(mine) === JSON.stringify(theirs)
    lines.push(`${file}: ${same ? 'identical' : 'DIFFERS'}`)
    return lines
  }
  const byName = new Map(theirs.map(e => [e.name, e]))
  const fields = new Set(theirs.flatMap(e => Object.keys(e)))
  const extra = mine.filter(e => !byName.has(e.name)).map(e => e.name)
  const missing = theirs.filter(e => !mine.some(m => m.name === e.name)).map(e => e.name)
  lines.push(`${file}: ${mine.length} built, ${theirs.length} in minecraft-data` +
    (extra.length ? `; only built: ${extra.join(', ')}` : '') + (missing.length ? `; only minecraft-data: ${missing.join(', ')}` : ''))
  for (const k of fields) {
    let agree = 0
    const diffs = []
    for (const m of mine) {
      const t = byName.get(m.name)
      if (!t) continue
      if (JSON.stringify(m[k]) === JSON.stringify(t[k])) agree++
      else diffs.push(`${m.name}: ${JSON.stringify(t[k])} vs built ${JSON.stringify(m[k])}`)
    }
    if (diffs.length) lines.push(`  ${k}: ${agree} agree, ${diffs.length} differ, e.g. ${diffs.slice(0, 3).join('; ')}`)
  }
  return lines
}

function check (version, outDir) {
  const theirs = path.join(mcDataDir(), 'data', 'pc', version)
  const ctx = context(version)
  // Built without a previous version, so every field is derived and the rules are what is checked.
  for (const [file, build] of Object.entries(BUILDERS)) {
    if (file === 'materials') continue
    const mine = build(ctx, null)
    writeJson(path.join(outDir, file + '.json'), mine)
    const t = path.join(theirs, file + '.json')
    if (!fs.existsSync(t)) { console.log(`${file}: minecraft-data has none`); continue }
    for (const l of compare(file, mine, readJson(t))) console.log(l)
  }
}

const args = process.argv.slice(2)
if (args[0] === '--check') {
  check(args[1], args[2] ?? fs.mkdtempSync(path.join(os.tmpdir(), 'supplement-check-')))
} else if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const wanted = args.length ? args : VERSIONS.versions.map(v => v.version)
  for (const name of wanted) {
    const v = VERSIONS.versions.find(x => x.version === name)
    if (!v) throw new Error(`${name} is not in versions.json`)
    buildVersion(v, path.join(supplementDir, 'pc', v.version))
    console.log(`${v.version}: built`)
  }
}
