// Makes the tables under data/semantics from what extract.mjs and java/OldRegistries.java wrote.
//
//   node tools/semantics/compile.mjs --raw <folder extract.mjs wrote> --ref <folder with the reports> [--check]
//
// The tables hold names in the order the game numbers them, and nothing else from the jars. A
// table is written once per protocol where it changed; `lib/semantics.js` in the harness reads
// them back.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROTOCOLS } from '../../tests/harness/lib/versions.js'
import { BY_HAND, ENUMS, TABLES } from './enums.mjs'
import { entityData, oldBoxes } from './entities.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : process.argv[i + 1] }
const [raw, ref] = [arg('raw'), arg('ref')]
if (!raw || !ref) throw new Error('usage: compile.mjs --raw <folder> --ref <folder> [--check]')
const sources = JSON.parse(fs.readFileSync(path.join(raw, 'sources.json')))
const problems = []
const outputs = new Map()

// --- enums

const enums = {}
for (const [name, def] of Object.entries(ENUMS)) {
  const byClass = new RegExp('(' + def.class.replaceAll('$(', '\\$(').replace(/\$(?=[A-Z])/g, '\\$') + ')$')
  let before = null
  enums[name] = {}
  for (const p of PROTOCOLS) {
    const all = (enums.cache ??= new Map()).get(p) ?? JSON.parse(fs.readFileSync(path.join(raw, `${p}.json`))).enums
    enums.cache.set(p, all)
    const named = p >= 498
    const hits = all.filter(e => named
      ? byClass.test(e.class)
      : def.has?.every(k => e.constants.some(c => c.name === k)) && (!def.only || e.constants.length === def.has.length))
    const lists = new Set(hits.map(e => e.constants.map(c => c.name).join()))
    if (lists.size > 1) problems.push(`enum ${name} is ambiguous in ${p}: ${[...lists].join(' / ')}`)
    let list = null
    if (hits.length) {
      const constants = hits[0].constants
      if (def.id) {
        list = []
        const kept = constants.filter(c => typeof c.args[def.id[1]] === 'number' && c.args[def.id[1]] >= 0)
        for (const c of kept) list[c.args[def.id[1]]] = c.name
        if (list.some(n => n === undefined) || kept.length !== constants.length - constants.filter(c => c.name === 'NOT_SET').length) {
          problems.push(`enum ${name} in ${p}: IDs aren't dense`)
        }
      } else list = constants.map(c => c.name)
      if (p <= (def.akaUntil ?? Infinity)) list = list.map(n => def.aka?.[n] ?? n)
    }
    if (!list) for (const [from, l] of Object.entries(BY_HAND[name] ?? {})) if (p >= from) list = l
    const text = JSON.stringify(list)
    if (text !== before) {
      if (list || before !== null) enums[name][p] = list
      before = text
    }
  }
  if (!Object.keys(enums[name]).length) problems.push(`enum ${name} is in no jar`)
}
delete enums.cache
outputs.set('enums.json', '{\n' + Object.entries(enums).map(([n, t]) => `  ${JSON.stringify(n)}: {\n` +
  Object.entries(t).map(([p, l]) => `    "${p}": ${l ? JSON.stringify(l) : 'null'}`).join(',\n') + '\n  }').join(',\n') + '\n}\n')

// --- tables of plain constants

const tables = {}
for (const [name, def] of Object.entries(TABLES)) {
  tables[name] = {}
  let before = null
  for (const p of PROTOCOLS) {
    let table = null
    const hit = def.class && JSON.parse(fs.readFileSync(path.join(raw, `${p}.json`))).constants.find(c => c.class.endsWith('/' + def.class))
    if (hit) {
      table = {}
      for (const [n, v] of Object.entries(hit.values)) {
        if (def.names && !def.names.test(n) || def.not?.test(n)) continue
        table[v] = def.aka?.[n] ?? n
      }
    } else for (const [from, t] of Object.entries(def.by ?? {})) if (p >= from) table = t
    const text = JSON.stringify(table)
    if (text !== before) {
      if (table || before !== null) tables[name][p] = table
      before = text
    }
  }
  if (!Object.keys(tables[name]).length) problems.push(`table ${name} is in no jar`)
}
outputs.set('tables.json', '{\n' + Object.entries(tables).map(([n, t]) => `  ${JSON.stringify(n)}: {\n` +
  Object.entries(t).map(([p, l]) => `    "${p}": ${JSON.stringify(l)}`).join(',\n') + '\n  }').join(',\n') + '\n}\n')

// --- registries

const SKIP = new Set(['activity', 'memory_module_type', 'sensor_type', 'schedule', 'chunk_status', 'potion_ingredient', 'dimension'])
const strip = n => n.replace(/^minecraft:/, '')
function oldRegistries (p) {
  const file = path.join(raw, `${p}.registries.json`)
  const out = {}
  const all = Object.entries(JSON.parse(fs.readFileSync(file))).filter(([n]) => n !== 'entities').map(([, r]) => new Map(Object.entries(r).map(([id, n]) => [Number(id), strip(n)])))
  for (const r of all) {
    const names = new Set(r.values())
    const has = n => names.has(n)
    const kind = has('diamond_sword') ? 'item' : has('bedrock') ? 'block' : has('jump_boost') ? 'mob_effect'
      : has('sharpness') ? 'enchantment' : has('block.anvil.land') ? 'sound_event' : has('taiga') ? 'worldgen/biome'
        : has('awkward') ? 'potion' : has('creeper') ? 'entity_type' : has('explosion_emitter') ? 'particle_type'
          : has('hopper') && has('conduit') ? 'block_entity_type' : has('kebab') ? 'motive' : has('leave_game') ? 'custom_stat'
            : has('mined') ? 'stat_type' : null
    if (kind && !out[kind]) out[kind] = r
  }
  // 1.8 keeps its effects in a plain array: the first 23 of what 1.9 made a registry.
  if (p === 47) out.mob_effect = new Map([...oldRegistries(107).mob_effect].filter(([id]) => id <= 23))
  return out
}
const areas = fs.readdirSync(ref)
function readReport (version, name) {
  for (const area of areas) {
    for (const gen of ['generated', 'gen']) {
      const file = path.join(ref, area, version, gen, 'reports', name)
      if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file))
    }
  }
  throw new Error(`no ${name} report for ${version}`)
}
function reportRegistries (s) {
  const out = {}
  for (const [name, r] of Object.entries(readReport(s.version, 'registries.json'))) {
    out[strip(name)] = new Map(Object.entries(r.entries).map(([n, e]) => [e.protocol_id, strip(n)]))
  }
  return out
}

const names = { painting_variant: 'motive', attributes: 'attribute' }
const registries = {}
const previous = {}
const blockProperties = new Map() // block -> [[protocol, properties]]
for (const s of sources) {
  const regs = s.protocol < 477 ? oldRegistries(s.protocol) : reportRegistries(s)
  // The particles of 1.8 to 1.12.2 are an enum of (name, id, ...).
  if (s.protocol < 393) {
    const e = JSON.parse(fs.readFileSync(path.join(raw, `${s.protocol}.json`))).enums.find(e => e.constants.some(c => c.name === 'EXPLOSION_NORMAL'))
    regs.particle_type = new Map(e.constants.map(c => [c.args[1], c.args[0]]))
  }
  if (s.protocol >= 393) blockStates(s, regs.block)
  const here = new Map(Object.entries(regs).map(([n, r]) => [names[n] ?? n, r]))
  for (const n of new Set([...here.keys(), ...Object.keys(previous)])) {
    if (n.startsWith('worldgen/') && n !== 'worldgen/biome' || SKIP.has(n)) continue
    const r = here.get(n)
    const list = r ? [...r].sort((a, b) => a[0] - b[0]).map(([id, name]) => [id, name]) : null
    const text = JSON.stringify(list)
    if (previous[n]?.text === text || !list && !previous[n]) continue
    // A change is what was taken out of the list before, by name, and what was put in, by ID.
    // Numeric registries (before 1.13) have holes, so IDs are kept with every entry.
    const table = registries[n] ??= {}
    if (!list) table[s.protocol] = null
    else if (!previous[n]?.list) table[s.protocol] = { all: compact(list) }
    else table[s.protocol] = delta(previous[n].list, list)
    previous[n] = { text, list }
  }
}

// States are numbered block by block in the order of the registry, and within a block by its
// properties in alphabetical order, the last one fastest. So the properties are all that is kept.
function blockStates (s, blocks) {
  const report = readReport(s.version, 'blocks.json')
  let next = 0
  for (const [, name] of [...blocks].sort((a, b) => a[0] - b[0])) {
    const { properties = {}, states } = report[`minecraft:${name}`]
    const props = Object.entries(properties).sort(([a], [b]) => a < b ? -1 : 1)
    for (const state of [...states].sort((a, b) => a.id - b.id)) {
      let rest = state.id - next
      const same = [...props].reverse().every(([k, values]) => {
        const v = values[rest % values.length]
        rest = Math.floor(rest / values.length)
        return state.properties[k] === v
      })
      if (!same || rest) { problems.push(`${s.version}: state ${state.id} of ${name} isn't where its properties say`); break }
    }
    next += states.length
    const text = props.map(([k, v]) => `${k}=${v}`).join(';')
    const list = blockProperties.get(name) ?? []
    if ((list.at(-1)?.[1] ?? '') !== text) blockProperties.set(name, [...list, [s.protocol, text]])
  }
}

function compact (list) {
  const dense = list.every(([id], i) => id === i)
  return dense ? list.map(e => e[1]) : Object.fromEntries(list)
}

function delta (from, to) {
  const now = new Map(to.map(([id, n]) => [n, id]))
  const before = new Map(from.map(([id, n]) => [n, id]))
  const dense = l => l.every(([id], i) => id === i) && now.size === to.length && before.size === from.length
  if (!dense(from) || !dense(to)) return { all: compact(to) }
  const removed = from.filter(([, n]) => !now.has(n)).map(e => e[1])
  const added = to.filter(([, n]) => !before.has(n))
  const kept = from.filter(([, n]) => now.has(n)).map(e => e[1])
  const order = to.filter(([, n]) => before.has(n)).map(e => e[1])
  // An entry that changed places is taken out and put in again.
  const moved = new Set()
  let i = 0
  for (const n of order) {
    while (i < kept.length && moved.has(kept[i])) i++
    if (kept[i] === n) { i++; continue }
    moved.add(n)
  }
  if (moved.size > order.length / 4) return { all: compact(to) }
  const at = [...added, ...[...moved].map(n => [now.get(n), n])].sort((a, b) => a[0] - b[0])
  return { out: [...removed, ...moved], in: Object.fromEntries(at) }
}

outputs.set('registries.json', '{\n' + Object.entries(registries).sort(([a], [b]) => a < b ? -1 : 1).map(([n, t]) => `  ${JSON.stringify(n)}: {\n` +
  Object.entries(t).map(([p, d]) => `    "${p}": ${JSON.stringify(d)}`).join(',\n') + '\n  }').join(',\n') + '\n}\n')

const byProperties = {}
for (const [name, changes] of blockProperties) {
  changes.forEach(([from, text], i) => {
    if (text) (byProperties[text] ??= []).push(`${name} ${from}-${changes[i + 1] ? changes[i + 1][0] - 1 : ''}`)
  })
}
outputs.set('block_properties.json', '{\n' + Object.entries(byProperties).sort(([a], [b]) => a < b ? -1 : 1).map(([t, l]) => `  ${JSON.stringify(t)}: ${JSON.stringify(l.sort())}`).join(',\n') + '\n}\n')

// --- synched data

const readOld = p => JSON.parse(fs.readFileSync(path.join(raw, `${p}.registries.json`))).entities
const raws = new Map()
const readRaw = p => raws.get(p) ?? raws.set(p, JSON.parse(fs.readFileSync(path.join(raw, `${p}.json`)))).get(p)
const entities = { serializers: {}, classes: {}, types: {}, boxes: {} }
const lastText = new Map()
function changed (where, name, p, text) {
  const key = `${where} ${name}`
  if ((lastText.get(key) ?? null) === text) return
  lastText.set(key, text)
  if (where === 'serializers') entities.serializers[p] = text
  else (entities[where][name] ??= {})[p] = text
}
for (const [p, v] of entityData(sources, readRaw, readOld, problems)) {
  changed('serializers', '', p, v.serializers.join(' '))
  const classes = new Map(Object.values(v.types).flat().map(([n, fields]) => [n, fields.map(f => f.join(':')).join(' ')]))
  for (const n of new Set([...Object.keys(entities.classes), ...classes.keys()])) changed('classes', n, p, classes.get(n) ?? null)
  for (const n of new Set([...Object.keys(entities.types), ...Object.keys(v.types)])) changed('types', n, p, v.types[n]?.map(c => c[0]).join(' ') ?? null)
}
// From 1.14 on minecraft-data has every type's box.
for (const { protocol: p } of sources.filter(s => s.protocol < 477)) {
  // 1.13 has a register of entities that Facts.java reads, the ones before it have not.
  const boxes = oldBoxes(p, JSON.parse(fs.readFileSync(path.join(raw, `${p}.sizes.json`))), p < 393 ? readOld(p) : readRaw(p).entities)
  for (const [type, box] of Object.entries(boxes)) changed('boxes', type, p, box)
}
const lines = t => '{\n' + Object.entries(t).sort(([a], [b]) => a < b ? -1 : 1).map(([n, v]) => `    ${JSON.stringify(n)}: ${JSON.stringify(v)}`).join(',\n') + '\n  }'
outputs.set('entities.json', `{\n  "serializers": ${lines(entities.serializers)},\n  "classes": ${lines(entities.classes)},\n  "types": ${lines(entities.types)},\n  "boxes": ${lines(entities.boxes)}\n}\n`)

for (const p of problems) console.error(p)
if (problems.length) process.exitCode = 1
fs.mkdirSync(path.join(root, 'data', 'semantics'), { recursive: true })
for (const [name, text] of outputs) {
  const file = path.join(root, 'data', 'semantics', name)
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(file, 'utf8') !== text) { console.error(`${name} is out of date`); process.exitCode = 1 }
  } else fs.writeFileSync(file, text)
  console.log(name, text.length)
}
