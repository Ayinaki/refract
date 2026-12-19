// What a capture (capture.mjs) exercised: which packets of a version's protocol.json it holds, and
// which cases of the registry-keyed switches inside them its frames used (data component types,
// particle types, command argument and suggestion types, entity metadata types, debug
// subscriptions, slot and recipe display types, consume effects). Run parse.mjs first: this
// counts only what parses, so it matters only once every frame parses completely.
//
//   node check/coverage.mjs <version> [--json <out>]
//
// Everything listed as not seen has a layout that no real bytes checked. It also compares the
// protocol.json with the previous version's and lists what changed (a packet whose own layout or
// any type it uses differs, a registry-keyed case that is new or differs) and was not seen: the
// layouts of this version that are unconfirmed. Registry ID lists are left out of that comparison,
// since check/reports.mjs checks them against the reports.

import fs from 'node:fs'
import path from 'node:path'
import { VERSIONS, cacheDir, readJson, versionDataDir } from '../lib/common.mjs'
import { MAPPERS, STATES, BOUNDS } from '../protocol.mjs'
import { parser } from './proto.mjs'

const args = process.argv.slice(2)
const version = args[0]
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1] }
const proto = readJson(path.join(versionDataDir(version), 'protocol.json'))
const order = [VERSIONS.baseline.version, ...VERSIONS.versions.map(v => v.version)]
const mappers = MAPPERS.filter(m => !m.since || order.indexOf(version) >= order.indexOf(m.since))

// Each mapper's names, so a parsed {type, ...} object can be attributed to the switch it keys.
const names = {}
for (const m of mappers) {
  const node = m.at(proto)
  names[m.what] = new Set(Object.values(node[1].mappings))
}

const seenPackets = new Set()
const hits = Object.fromEntries(mappers.map(m => [m.what, new Set()]))
const note = (what, v) => { if (typeof v === 'string' && names[what].has(v)) hits[what].add(v) }

// Walks parsed packet data. The shapes are minecraft-data's: a component, particle, slot display
// or recipe display is { type, data }, a consume effect { type, ...its fields }, an entity
// metadata entry { key, type, value }, a command node's argument { name, parser, properties,
// suggestionType }. A `type` value counts for a switch only when no other switch keyed by `type`
// has an entry of that name (particle and slot display both have `item`), so nothing is counted
// as seen by mistake.
const BY_TYPE = ['data component types', 'particle types', 'slot display types', 'recipe display types', 'consume effect types', 'debug subscriptions', 'position source types']
  .filter(w => names[w])
function noteType (v) {
  if (typeof v !== 'string') return
  const owners = BY_TYPE.filter(w => names[w].has(v))
  if (owners.length === 1) hits[owners[0]].add(v)
}
function walk (n, packet) {
  if (Array.isArray(n)) { n.forEach(x => walk(x, packet)); return }
  if (!n || typeof n !== 'object' || Buffer.isBuffer(n)) return
  if ('parser' in n) {
    note('command argument types', n.parser)
    if (n.suggestionType && typeof n.suggestionType === 'object') note('command suggestion types', n.suggestionType.type)
  }
  if ('type' in n) {
    if ('key' in n && 'value' in n && packet === 'entity_metadata') note('entity data serializers', n.type)
    else noteType(n.type)
  }
  if ('category' in n) note('recipe book categories', n.category)
  if ('key' in n && packet === 'entity_update_attributes') note('attributes', n.key)
  if ('rule' in n && packet === 'set_game_rule') note('game rules', n.rule)
  for (const v of Object.values(n)) walk(v, packet)
}

const capture = opt('--capture') ?? path.join(cacheDir(), version, 'capture.jsonl')
const parsers = {}
for (const line of fs.readFileSync(capture, 'utf8').split('\n')) {
  if (!line) continue
  const { dir, state, id, data } = JSON.parse(line)
  const p = (parsers[`${state} ${dir}`] ??= parser(version, state, dir))
  const idBytes = []
  let x = id
  do { let b = x & 0x7f; x >>>= 7; if (x) b |= 0x80; idBytes.push(b) } while (x)
  try {
    const r = p.parsePacketBuffer(Buffer.concat([Buffer.from(idBytes), Buffer.from(data, 'base64')]))
    seenPackets.add(`${state} ${dir} ${r.data.name}`)
    walk(r.data.params, r.data.name)
  } catch {}
}

const out = { version, packets: { seen: [], notSeen: [] }, cases: {} }
for (const state of Object.keys(STATES)) {
  for (const bound of Object.keys(BOUNDS)) {
    const mappings = proto[state]?.[bound]?.types?.packet?.[1]?.[0]?.type?.[1]?.mappings ?? {}
    for (const name of Object.values(mappings)) {
      const key = `${state} ${bound} ${name}`
      ;(seenPackets.has(key) ? out.packets.seen : out.packets.notSeen).push(key)
    }
  }
}
for (const m of mappers) {
  const all = [...names[m.what]]
  out.cases[m.what] = { total: all.length, seen: all.filter(n => hits[m.what].has(n)), notSeen: all.filter(n => !hits[m.what].has(n)) }
}

// What changed since the previous version. A registry mapper's mappings are left out, and each
// registry-keyed switch is compared case by case rather than as part of the types holding it.
const prevVersion = VERSIONS.versions.find(v => v.version === version)?.previous
if (prevVersion) {
  const prevProto = readJson(path.join(versionDataDir(prevVersion), 'protocol.json'))
  const prevMappers = MAPPERS.filter(m => !m.since || order.indexOf(prevVersion) >= order.indexOf(m.since))
  // Normalized JSON of a type node: registry mappers without mappings, case switches as a marker.
  const normalizer = (p, ms) => {
    // A registry's mapper can appear more than once (SlotComponentType repeats the data
    // component types), so any mapper with the same mappings counts as that registry's.
    const registryMappings = new Map(ms.map(m => [JSON.stringify(m.at(p)[1].mappings), m.what]))
    const caseNodes = new Set(ms.filter(m => m.cases).map(m => m.cases(p)))
    const norm = n => {
      if (Array.isArray(n) && n[0] === 'mapper' && registryMappings.has(JSON.stringify(n[1].mappings))) {
        return ['mapper', { type: n[1].type, registry: registryMappings.get(JSON.stringify(n[1].mappings)) }]
      }
      if (caseNodes.has(n)) return ['switch', { compareTo: n[1].compareTo, cases: 'registry' }]
      if (Array.isArray(n)) return n.map(norm)
      if (n && typeof n === 'object') return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, norm(v)]))
      return n
    }
    return n => JSON.stringify(norm(n))
  }
  const norm = normalizer(proto, mappers)
  const prevNorm = normalizer(prevProto, prevMappers)
  // The named types a type node uses. A registry-keyed switch is not followed: its cases are
  // compared one by one below, so a changed case is listed as that case, not as every packet
  // that can hold it.
  const caseSwitches = new Set(mappers.filter(m => m.cases).map(m => m.cases(proto)))
  const refs = (n, acc = new Set()) => {
    if (typeof n === 'string') { acc.add(n); return acc }
    if (caseSwitches.has(n)) return acc
    if (!Array.isArray(n)) return acc
    const [kind, o] = n
    if (kind === 'container') for (const f of o) refs(f.type, acc)
    else if (kind === 'switch') { for (const t of Object.values(o.fields ?? {})) refs(t, acc); if (o.default) refs(o.default, acc) }
    else if (kind === 'option') refs(o, acc)
    else if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        if (['type', 'countType', 'default'].includes(k)) refs(v, acc)
        else if (v && typeof v === 'object' && !Array.isArray(v) && 'type' in v) refs(v.type, acc)
      }
    }
    return acc
  }
  // Types of a namespace: its own, then the global ones.
  const lookup = (p, state, bound, name) => p[state]?.[bound]?.types?.[name] ?? p.types?.[name]
  // Why a named type differs from the previous version's, or null: 'X' when its own layout does,
  // 'X > Y' when it uses a type Y that does.
  const changed = (state, bound, name, memo, stack = new Set()) => {
    const key = `${state} ${bound} ${name}`
    if (memo.has(key)) return memo.get(key)
    const cur = lookup(proto, state, bound, name)
    if (cur === undefined || cur === 'native' || stack.has(key)) return null
    stack.add(key)
    const before = lookup(prevProto, state, bound, name)
    let r = before === undefined ? `${name} (new)` : norm(cur) !== prevNorm(before) ? name : null
    if (!r) r = usesChanged(state, bound, cur, memo, stack, name)
    memo.set(key, r)
    return r
  }
  const usesChanged = (state, bound, node, memo, stack = new Set(), via) => {
    for (const t of refs(node)) {
      const why = changed(state, bound, t, memo, stack)
      if (why) return via ? `${via} > ${why}` : why
    }
    return null
  }
  const memo = new Map()
  out.unconfirmed = { packets: [], cases: {} }
  // A packet's layout is its case in the packet switch, usually the name of a type (which may be
  // shared, like packet_common_transfer, and may be renamed between versions).
  const packetType = (p, state, bound, name) => {
    const t = p[state]?.[bound]?.types?.packet?.[1]?.[1]?.type?.[1]?.fields?.[name]
    return typeof t === 'string' ? lookup(p, state, bound, t) : t
  }
  for (const key of out.packets.notSeen) {
    const [state, bound, name] = key.split(' ')
    const cur = packetType(proto, state, bound, name)
    const before = packetType(prevProto, state, bound, name)
    const why = before === undefined ? 'new packet' : norm(cur) !== prevNorm(before) ? 'own layout' : usesChanged(state, bound, cur, memo)
    if (why) out.unconfirmed.packets.push({ packet: key, why })
  }
  // Cases are compared by name: their IDs move when a registry gains entries.
  for (const m of mappers.filter(m => m.cases)) {
    const casesOf = (p, ms) => {
      const mm = ms.find(x => x.what === m.what)
      if (!mm) return {}
      const sw = mm.cases(p)[1]
      const at = mm.at(p)[1].mappings
      return Object.fromEntries(Object.values(at).map(n => [n, sw.fields[n] ?? sw.default ?? 'void']))
    }
    const now = casesOf(proto, mappers)
    const before = casesOf(prevProto, prevMappers)
    const list = []
    for (const n of out.cases[m.what].notSeen) {
      const why = before[n] === undefined ? 'new entry' : norm(now[n]) !== prevNorm(before[n]) ? 'own layout' : usesChanged('play', 'toClient', now[n], memo)
      if (why) list.push({ case: n, why })
    }
    out.unconfirmed.cases[m.what] = list
  }
}

console.log(`${version}: ${out.packets.seen.length} of ${out.packets.seen.length + out.packets.notSeen.length} packets seen`)
for (const [what, c] of Object.entries(out.cases)) console.log(`  ${what}: ${c.seen.length} of ${c.total} seen`)
if (out.unconfirmed) {
  console.log(`changed since ${prevVersion} and not seen:`)
  for (const { packet, why } of out.unconfirmed.packets) console.log(`  packet ${packet}: ${why}`)
  for (const [what, l] of Object.entries(out.unconfirmed.cases)) for (const c of l) console.log(`  ${what} ${c.case}: ${c.why}`)
}
const jsonOut = opt('--json')
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 2) + '\n')
