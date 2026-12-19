// Builds data/supplement/pc/<version>/protocol.json and packetNames.json.
//
//     SUPPLEMENT_CACHE=<dir> MINECRAFT_DATA=<minecraft-data checkout> node tools/supplement/protocol.mjs [version...]
//
// The previous version's protocol.json is the starting point. Then, mechanically:
//
// - Each state's packet list and IDs come from the version's reports/packets.json. A packet keeps
//   the minecraft-data name it had in the previous version (matched through the previous
//   version's report by its vanilla name), so names continue from minecraft-data's.
// - The mappers that list a registry's entries by protocol ID (data component types, particle
//   types, command argument types, entity data serializers and the rest, MAPPERS below) are
//   rebuilt from the version's registries, keeping minecraft-data's name for every entry it had.
//
// What cannot be done mechanically, the wire layouts, comes from tools/supplement/layouts/<version>.json,
// written by hand from the jar (see README.md). It replaces whole types and packets, adds or
// replaces fields of the switches keyed by those mappers, and names new packets. The build fails
// if a packet or a switch entry is left without a layout.

import fs from 'node:fs'
import path from 'node:path'
import { VERSIONS, cacheDir, readJson, writeJson, readReport, registryEntries, supplementDir, toolsDir, versionDataDir } from './lib/common.mjs'
import { metadataKey } from './build.mjs'

export const STATES = { handshaking: 'handshake', status: 'status', login: 'login', configuration: 'configuration', play: 'play' }
export const BOUNDS = { toClient: 'clientbound', toServer: 'serverbound' }

/** Packets minecraft-data has that are not in Mojang's report: the pre-Netty server list ping. */
const EXTRA = { 'handshaking/toServer': { 0xfe: 'legacy_server_list_ping' } }

const hex = id => '0x' + id.toString(16).padStart(2, '0')
const pascal = s => s.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join('')

/** The vanilla packets of a state and bound, by ID. */
function reportPackets (version, state, bound) {
  const rep = readReport(version, 'packets.json')[STATES[state]]?.[BOUNDS[bound]] ?? {}
  return new Map(Object.entries(rep).map(([name, v]) => [v.protocol_id, name]))
}

function packetMapper (proto, state, bound) {
  return proto[state]?.[bound]?.types?.packet?.[1]?.[0]?.type?.[1]?.mappings ?? {}
}

/** Finds the `mapper` node at a path of field and type names below a top-level type. */
function find (root, steps) {
  let node = root
  for (const s of steps) {
    if (node === undefined) return undefined
    if (typeof s === 'function') node = s(node)
    else node = node[s]
  }
  return node
}
const field = name => node => {
  // A container's field, a switch's case, or an array's element type.
  if (Array.isArray(node) && node[0] === 'container') return node[1].find(f => f.name === name)?.type
  if (Array.isArray(node) && node[0] === 'switch') return node[1].fields[name]
  if (Array.isArray(node) && (node[0] === 'array' || node[0] === 'option')) return field(name)(node[0] === 'array' ? node[1].type : node[1])
  return undefined
}
const elem = node => Array.isArray(node) && node[0] === 'array' ? node[1].type : Array.isArray(node) && node[0] === 'option' ? node[1] : undefined

/**
 * Mappers that list a registry's entries by protocol ID. `at` finds the mapper; `naming` names an
 * entry the previous version didn't have, the way minecraft-data names the others in that mapper.
 * `cases` finds the switch keyed by the mapper, whose cases must cover every entry unless it has
 * a default. `since` marks a mapper that a version's layout file introduces: it is skipped before
 * that version and starts empty in it.
 */
export const MAPPERS = [
  { what: 'data component types', registry: 'minecraft:data_component_type', at: p => p.types.SlotComponentType, cases: p => find(p.types.SlotComponent, [field('data')]) },
  { what: 'particle types', registry: 'minecraft:particle_type', at: p => find(p.types.Particle, [field('type')]), cases: p => find(p.types.Particle, [field('data')]) },
  { what: 'consume effect types', registry: 'minecraft:consume_effect_type', at: p => find(p.types.ItemConsumeEffect, [field('type')]), cases: p => p.types.ItemConsumeEffect[1][1].type },
  { what: 'position source types', registry: 'minecraft:position_source_type', at: p => find(p.types.Particle, [field('data'), field('vibration'), field('positionType')]) },
  { what: 'slot display types', registry: 'minecraft:slot_display', at: p => find(p.play.toClient.types.SlotDisplay, [field('type')]), cases: p => find(p.play.toClient.types.SlotDisplay, [field('data')]) },
  { what: 'recipe display types', registry: 'minecraft:recipe_display', at: p => find(p.play.toClient.types.RecipeDisplay, [field('type')]), cases: p => find(p.play.toClient.types.RecipeDisplay, [field('data')]) },
  { what: 'recipe book categories', registry: 'minecraft:recipe_book_category', at: p => find(p.play.toClient.types.packet_recipe_book_add, [field('entries'), field('recipe'), field('category')]) },
  { what: 'command argument types', registry: 'minecraft:command_argument_type', naming: k => 'minecraft:' + k, at: p => find(p.types.command_node, [field('extraNodeData'), field('2'), field('parser')]), cases: p => find(p.types.command_node, [field('extraNodeData'), field('2'), field('properties')]) },
  { what: 'command suggestion types', registry: 'minecraft:command_suggestion_type', naming: k => 'minecraft:' + k, since: '26.4', at: p => find(p.types.command_node, [field('extraNodeData'), field('2'), field('suggestionType'), field('1'), field('type')]), cases: p => find(p.types.command_node, [field('extraNodeData'), field('2'), field('suggestionType'), field('1'), field('data')]) },
  { what: 'game rules', registry: 'minecraft:game_rule', since: '26.4.1', at: p => find(p.play.toServer.types.packet_set_game_rule, [field('entries'), field('rule')]) },
  { what: 'attributes', registry: 'minecraft:attribute', at: p => find(p.play.toClient.types.packet_entity_update_attributes, [field('properties'), field('key')]) },
  { what: 'debug subscriptions', registry: 'minecraft:debug_subscription', naming: pascal, at: p => p.types.DebugSubscriptionDataType, cases: p => find(p.types.DebugSubscriptionUpdate, [n => n[1][1].type, n => n[1].default, field('payload'), elem]) },
  { what: 'entity data serializers', serializers: true, naming: f => f.toLowerCase(), at: p => find(p.types.entityMetadataEntry, [field('type')]), cases: p => find(p.types.entityMetadataEntry, [field('value')]) }
]

/** The entries of a mapper's source in a version, by protocol ID: registry names, or serializer field names. */
function sourceEntries (version, m) {
  if (m.serializers) return readJson(path.join(cacheDir(), version, 'facts.json')).entity_data_serializers.map((name, id) => ({ id, name }))
  return registryEntries(readReport(version, 'registries.json'), m.registry)
}

/** Whether version a is older than version b, by their order in versions.json. */
function versionBefore (a, b) {
  const order = [VERSIONS.baseline.version, ...VERSIONS.versions.map(v => v.version)]
  if (!order.includes(a) || !order.includes(b)) throw new Error(`unknown version ${a} or ${b}`)
  return order.indexOf(a) < order.indexOf(b)
}

function mapperNode (proto, m) {
  const node = m.at(proto)
  if (!Array.isArray(node) || node[0] !== 'mapper') throw new Error(`protocol.json has no mapper for ${m.what}`)
  return node[1]
}

function rebuildMappers (proto, prevProto, version, prevVersion, layout, problems) {
  for (const m of MAPPERS) {
    if (m.since && versionBefore(version, m.since)) continue
    const node = mapperNode(proto, m)
    // A mapper new in this version starts from nothing: every entry is new.
    const fresh = m.since === version
    const prevEntries = fresh ? [] : sourceEntries(prevVersion, m)
    const prevById = fresh ? {} : mapperNode(prevProto, m).mappings
    // minecraft-data's name for each source entry the previous version had.
    const known = new Map()
    for (const { id, name } of prevEntries) if (prevById[String(id)] !== undefined) known.set(name, prevById[String(id)])
    if (known.size !== Object.keys(prevById).length) {
      problems.push(`${m.what}: the previous mapper has ${Object.keys(prevById).length} entries, its source ${prevEntries.length}`)
    }
    const naming = m.naming ?? (k => k)
    const names = layout.mapperNames?.[m.what] ?? {}
    const mappings = {}
    for (const { id, name } of sourceEntries(version, m)) mappings[String(id)] = names[name] ?? known.get(name) ?? naming(name)
    node.mappings = mappings
    if (!m.cases) continue
    const sw = m.cases(proto)
    if (!Array.isArray(sw) || sw[0] !== 'switch') throw new Error(`protocol.json has no switch for ${m.what}`)
    const now = new Set(Object.values(mappings))
    for (const k of Object.keys(sw[1].fields)) {
      if (!now.has(k) && !/^\d+$/.test(k)) delete sw[1].fields[k]
    }
    const added = layout.cases?.[m.what] ?? {}
    for (const [k, v] of Object.entries(added)) {
      if (!now.has(k)) problems.push(`${m.what}: layout gives a case for ${k}, which the version doesn't have`)
      if (v === null) delete sw[1].fields[k]
      else sw[1].fields[k] = v
    }
    // A switch without a matching case reads nothing, so an entry the previous version had keeps
    // its case or its lack of one. A new entry must be given one in the layout file, null for
    // "no data", so that nothing new is read as nothing by accident.
    const old = new Set(Object.values(prevById))
    for (const k of now) {
      if (!old.has(k) && !(k in added)) problems.push(`${m.what}: new entry ${k} needs a case in the layout file (null for none)`)
    }
  }
}

function rebuildPackets (proto, prevProto, version, prevVersion, layout, problems) {
  const names = {}
  for (const state of Object.keys(STATES)) {
    names[state] = {}
    for (const bound of Object.keys(BOUNDS)) {
      const prevMcByVanilla = new Map()
      const prevReport = reportPackets(prevVersion, state, bound)
      const prevMap = packetMapper(prevProto, state, bound)
      for (const [id, vanilla] of prevReport) if (prevMap[hex(id)]) prevMcByVanilla.set(vanilla, prevMap[hex(id)])
      const report = reportPackets(version, state, bound)
      const extra = EXTRA[`${state}/${bound}`] ?? {}
      const given = layout.packetNames?.[state]?.[bound] ?? {}
      const mappings = {}
      const fields = {}
      const list = []
      const ids = [...report.keys(), ...Object.keys(extra).map(Number)].sort((a, b) => a - b)
      const holder = proto[state][bound] ?? (proto[state][bound] = { types: {} })
      for (const id of ids) {
        const vanilla = report.get(id) ?? null
        const name = vanilla ? (given[vanilla] ?? prevMcByVanilla.get(vanilla) ?? vanilla.replace(/^minecraft:/, '').replaceAll('/', '_')) : extra[id]
        const prevField = prevProto[state]?.[bound]?.types?.packet?.[1]?.[1]?.type?.[1]?.fields?.[name]
        const typeName = prevField ?? 'packet_' + name
        mappings[hex(id)] = name
        fields[name] = typeName
        list.push({ id, name, registryName: vanilla })
        if (holder.types[typeName] === undefined && proto.types[typeName] === undefined) {
          problems.push(`${state} ${bound} ${hex(id)} ${vanilla}: new packet ${name} has no layout`)
        }
      }
      if (Object.keys(holder.types).length === 0 && ids.length === 0) {
        holder.types.packet = ['container', [{ name: 'name', type: ['mapper', { type: 'varint', mappings: {} }] }, { name: 'params', type: ['switch', { compareTo: 'name', fields: {} }] }]]
      }
      holder.types.packet = ['container', [
        { name: 'name', type: ['mapper', { type: 'varint', mappings }] },
        { name: 'params', type: ['switch', { compareTo: 'name', fields }] }
      ]]
      // Packet types no packet uses any more.
      const used = new Set(Object.values(fields))
      for (const t of Object.keys(holder.types)) {
        if (t.startsWith('packet_') && !used.has(t) && !isReferenced(proto, t)) delete holder.types[t]
      }
      names[state][bound] = list
    }
  }
  return names
}

function isReferenced (proto, typeName) {
  return JSON.stringify(proto).split(`"${typeName}"`).length > 2
}

/** Applies a layout file's replacements: whole top-level types and per-state types. `null` deletes. */
function applyLayout (proto, layout) {
  for (const [k, v] of Object.entries(layout.types ?? {})) {
    if (v === null) delete proto.types[k]
    else proto.types[k] = v
  }
  for (const state of Object.keys(STATES)) {
    for (const bound of Object.keys(BOUNDS)) {
      const t = layout[state]?.[bound]?.types
      if (!t) continue
      const holder = proto[state][bound] ?? (proto[state][bound] = { types: {} })
      for (const [k, v] of Object.entries(t)) {
        if (v === null) delete holder.types[k]
        else holder.types[k] = v
      }
    }
  }
}

/** Every type name a protocol uses must be defined, by protodef's own or protocol.json's types. */
function checkTypes (proto, problems) {
  const native = new Set(['container', 'switch', 'array', 'option', 'mapper', 'bitfield', 'bitflags', 'pstring', 'buffer', 'void',
    'count', 'native', 'topBitSetTerminatedArray', 'entityMetadataLoop', 'registryEntryHolder', 'registryEntryHolderSet'])
  for (const state of Object.keys(STATES)) {
    for (const bound of Object.keys(BOUNDS)) {
      const local = proto[state]?.[bound]?.types ?? {}
      const known = t => native.has(t) || proto.types[t] !== undefined || local[t] !== undefined
      const walk = (n, where) => {
        if (typeof n === 'string') { if (!known(n)) problems.push(`${state} ${bound} ${where}: unknown type ${n}`); return }
        if (!Array.isArray(n)) return
        const [kind, opts] = n
        if (typeof kind === 'string' && !known(kind)) problems.push(`${state} ${bound} ${where}: unknown type ${kind}`)
        if (kind === 'container') opts.forEach(f => walk(f.type, where))
        else if (kind === 'switch') { Object.values(opts.fields).forEach(f => walk(f, where)); if (opts.default !== undefined) walk(opts.default, where) }
        else if (kind === 'array') walk(opts.type, where)
        else if (kind === 'option') walk(opts, where)
        else if (kind === 'mapper') walk(opts.type, where)
        else if (kind === 'registryEntryHolder') { if (opts.otherwise) walk(opts.otherwise.type, where) }
        else if (kind === 'registryEntryHolderSet') { if (opts.otherwise) walk(opts.otherwise.type, where) }
        else if (kind === 'pstring' || kind === 'buffer') { if (opts.countType) walk(opts.countType, where) }
        else if (kind === 'entityMetadataLoop' || kind === 'topBitSetTerminatedArray') walk(opts.type, where)
      }
      for (const [k, v] of Object.entries(local)) walk(v, k)
    }
  }
}

export function buildProtocol (v) {
  const prevDir = versionDataDir(v.previous)
  const prevProto = readJson(path.join(prevDir, 'protocol.json'))
  const proto = structuredClone(prevProto)
  const layoutFile = path.join(toolsDir, 'layouts', v.version + '.json')
  const layout = fs.existsSync(layoutFile) ? readJson(layoutFile) : {}
  const problems = []
  applyLayout(proto, layout)
  rebuildMappers(proto, prevProto, v.version, v.previous, layout, problems)
  const names = rebuildPackets(proto, prevProto, v.version, v.previous, layout, problems)
  checkTypes(proto, problems)
  return { proto, names, problems }
}

if (process.argv[1] && path.basename(process.argv[1]) === 'protocol.mjs') {
  const wanted = process.argv.slice(2)
  let failed = false
  for (const v of VERSIONS.versions) {
    if (wanted.length && !wanted.includes(v.version)) continue
    const { proto, names, problems } = buildProtocol(v)
    const out = path.join(supplementDir, 'pc', v.version)
    writeJson(path.join(out, 'protocol.json'), proto)
    const packetNames = {}
    for (const [state, bounds] of Object.entries(names)) {
      packetNames[state] = {}
      for (const [bound, list] of Object.entries(bounds)) {
        packetNames[state][bound] = list.map(p => ({ id: hex(p.id), name: p.name, registryName: p.registryName }))
      }
    }
    writeJson(path.join(out, 'packetNames.json'), packetNames)
    for (const p of problems) console.log(`${v.version}: ${p}`)
    if (problems.length) failed = true
    console.log(`${v.version}: protocol.json written${problems.length ? ` with ${problems.length} problems` : ''}`)
  }
  if (failed) process.exitCode = 1
}
