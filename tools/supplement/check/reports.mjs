// Checks a version's data against Mojang's own reports and, where a capture exists, against what
// the vanilla server sent on the wire. It never reads the builder's code paths, only the outputs.
//
//   node check/reports.mjs [version...]          (default: 26.1 and every supplement version)
//
// For 26.1 it checks minecraft-data's own files the same way.
//
// (a) Packets: in each state and direction, protocol.json's packet mapper lists exactly the IDs of
//     reports/packets.json (plus minecraft-data's pre-Netty legacy ping), every name in it has a
//     type in the switch, and, for supplement versions, packetNames.json pairs each ID with the
//     report's registry name and protocol.json's name.
// (b) Registries: items, entities, effects, particles, sounds and attributes against
//     reports/registries.json; every block's ID and state range and default state against
//     reports/blocks.json; every registry mapper in protocol.json (tools/supplement/protocol.mjs
//     MAPPERS) against its registry; the data-driven enchantments and biomes against the order the
//     server sent them in its registry_data packets, when <cache>/<version>/capture.jsonl exists.
//
// Prints one line per check and exits with 1 if any failed.

import fs from 'node:fs'
import path from 'node:path'
import { VERSIONS, cacheDir, readJson, readReport, registryEntries, stripNs, versionDataDir } from '../lib/common.mjs'
import { MAPPERS, STATES, BOUNDS } from '../protocol.mjs'
import { parser } from './proto.mjs'

const wanted = process.argv.slice(2)
const versions = wanted.length ? wanted : [VERSIONS.baseline.version, ...VERSIONS.versions.map(v => v.version)]
const hex = id => '0x' + id.toString(16).padStart(2, '0')
const LEGACY = { 'handshaking/toServer': new Set(['0xfe']) }
let failures = 0

function report (version, what, problems, detail = '') {
  const ok = problems.length === 0
  if (!ok) failures++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${version} ${what}${detail ? ': ' + detail : ''}`)
  for (const p of problems.slice(0, 10)) console.log(`       ${p}`)
  if (problems.length > 10) console.log(`       ... and ${problems.length - 10} more`)
}

function checkPackets (version, dir) {
  const proto = readJson(path.join(dir, 'protocol.json'))
  const packets = readReport(version, 'packets.json')
  const namesFile = path.join(dir, 'packetNames.json')
  const names = fs.existsSync(namesFile) ? readJson(namesFile) : null
  let total = 0
  const problems = []
  for (const [state, rs] of Object.entries(STATES)) {
    for (const [bound, rb] of Object.entries(BOUNDS)) {
      const rep = new Map(Object.entries(packets[rs]?.[rb] ?? {}).map(([n, v]) => [hex(v.protocol_id), n]))
      const packet = proto[state]?.[bound]?.types?.packet
      const mappings = packet?.[1]?.[0]?.type?.[1]?.mappings ?? {}
      const fields = packet?.[1]?.[1]?.type?.[1]?.fields ?? {}
      const legacy = LEGACY[`${state}/${bound}`] ?? new Set()
      for (const id of rep.keys()) if (!(id in mappings)) problems.push(`${state} ${bound} ${id} ${rep.get(id)}: missing from protocol.json`)
      for (const [id, name] of Object.entries(mappings)) {
        if (!rep.has(id) && !legacy.has(id)) problems.push(`${state} ${bound} ${id} ${name}: not in the report`)
        const t = fields[name]
        if (t === undefined) problems.push(`${state} ${bound} ${name}: no type in the switch`)
        else if (typeof t === 'string' && proto[state][bound].types[t] === undefined && proto.types[t] === undefined) problems.push(`${state} ${bound} ${name}: type ${t} undefined`)
      }
      total += rep.size
      if (!names) continue
      const list = names[state]?.[bound] ?? []
      const byId = new Map(list.map(p => [p.id, p]))
      for (const [id, vanilla] of rep) {
        const p = byId.get(id)
        if (!p) problems.push(`packetNames ${state} ${bound} ${id}: missing`)
        else if (p.registryName !== vanilla) problems.push(`packetNames ${state} ${bound} ${id}: ${p.registryName}, report ${vanilla}`)
        else if (p.name !== mappings[id]) problems.push(`packetNames ${state} ${bound} ${id}: name ${p.name}, protocol.json ${mappings[id]}`)
      }
      for (const p of list) if (!rep.has(p.id) && !legacy.has(p.id)) problems.push(`packetNames ${state} ${bound} ${p.id}: not in the report`)
    }
  }
  report(version, '(a) packet IDs and names', problems, `${total} packets in the report${names ? ', packetNames.json included' : ''}`)
}

/** Compares a file's [{id, name}] with a registry; `offset` is minecraft-data's numbering shift. */
function checkRegistry (version, dir, file, registry, offset = 0) {
  const entries = registryEntries(readReport(version, 'registries.json'), registry)
  const mine = readJson(path.join(dir, file + '.json'))
  const problems = []
  const byId = new Map(mine.map(e => [e.id, e]))
  for (const { id, name } of entries) {
    const e = byId.get(id + offset)
    if (!e) problems.push(`${name} (${id}): missing`)
    else if (e.name !== name) problems.push(`${id + offset}: ${e.name}, report ${name}`)
  }
  if (mine.length !== entries.length) problems.push(`${mine.length} entries, report ${entries.length}`)
  report(version, `(b) ${file}.json`, problems, `${entries.length} entries against ${registry}`)
}

function checkEffects (version, dir) {
  // minecraft-data names effects in PascalCase (Speed, JumpBoost), and minecraft:unluck BadLuck;
  // the IDs must still match.
  const alias = { unluck: 'badluck' }
  const entries = registryEntries(readReport(version, 'registries.json'), 'minecraft:mob_effect')
  const mine = readJson(path.join(dir, 'effects.json'))
  const squash = s => s.replaceAll('_', '').toLowerCase()
  const problems = []
  for (const { id, name } of entries) {
    const e = mine.find(x => x.id === id)
    if (!e) problems.push(`${name} (${id}): missing`)
    else if (squash(e.name) !== (alias[name] ?? squash(name))) problems.push(`${id}: ${e.name} (${e.displayName}), report ${name}`)
  }
  if (mine.length !== entries.length) problems.push(`${mine.length} entries, report ${entries.length}`)
  report(version, '(b) effects.json', problems, `${entries.length} entries against minecraft:mob_effect (names compared without case and underscores)`)
}

function checkAttributes (version, dir) {
  const entries = registryEntries(readReport(version, 'registries.json'), 'minecraft:attribute')
  const mine = readJson(path.join(dir, 'attributes.json'))
  const problems = []
  const have = new Set(mine.map(a => stripNs(a.resource)))
  for (const { name } of entries) if (!have.has(name)) problems.push(`${name}: missing`)
  if (mine.length !== entries.length) problems.push(`${mine.length} entries, report ${entries.length}`)
  report(version, '(b) attributes.json', problems, `${entries.length} entries against minecraft:attribute (attributes.json has no IDs)`)
}

function checkBlocks (version, dir) {
  const entries = registryEntries(readReport(version, 'registries.json'), 'minecraft:block')
  const rep = readReport(version, 'blocks.json')
  const mine = readJson(path.join(dir, 'blocks.json'))
  const byName = new Map(mine.map(b => [b.name, b]))
  const problems = []
  let states = 0
  for (const { id, name } of entries) {
    const b = byName.get(name)
    const r = rep['minecraft:' + name]
    const ids = r.states.map(s => s.id)
    const min = Math.min(...ids); const max = Math.max(...ids)
    const def = r.states.find(s => s.default).id
    states += ids.length
    if (!b) { problems.push(`${name}: missing`); continue }
    if (b.id !== id) problems.push(`${name}: id ${b.id}, report ${id}`)
    if (b.minStateId !== min || b.maxStateId !== max) problems.push(`${name}: states ${b.minStateId}-${b.maxStateId}, report ${min}-${max}`)
    if (b.defaultState !== def) problems.push(`${name}: default state ${b.defaultState}, report ${def}`)
    if (max - min + 1 !== ids.length) problems.push(`${name}: report's state IDs are not contiguous`)
    // minecraft-data lists each property's values; their product is the state count.
    const product = (b.states ?? []).reduce((n, p) => n * (p.num_values ?? p.values?.length ?? 1), 1)
    if (product !== ids.length) problems.push(`${name}: properties give ${product} states, report ${ids.length}`)
  }
  if (mine.length !== entries.length) problems.push(`${mine.length} blocks, report ${entries.length}`)
  report(version, '(b) blocks.json', problems, `${entries.length} blocks, ${states} block states`)
}

function checkMappers (version, dir) {
  const proto = readJson(path.join(dir, 'protocol.json'))
  const registries = readReport(version, 'registries.json')
  const order = [VERSIONS.baseline.version, ...VERSIONS.versions.map(v => v.version)]
  for (const m of MAPPERS) {
    if (m.since && order.indexOf(version) < order.indexOf(m.since)) continue
    const node = m.at(proto)
    const problems = []
    if (!Array.isArray(node) || node[0] !== 'mapper') { report(version, `(b) mapper ${m.what}`, ['not found']); continue }
    const mappings = node[1].mappings
    let n
    if (m.serializers) {
      const f = path.join(cacheDir(), version, 'facts.json')
      if (!fs.existsSync(f)) continue
      n = readJson(f).entity_data_serializers.length
    } else {
      const entries = registryEntries(registries, m.registry)
      n = entries.length
      // Names minecraft-data gave entries are kept; an entry's own name must match where the
      // mapper uses registry names (with or without the namespace).
      for (const { id, name } of entries) {
        const got = mappings[String(id)]
        if (got === undefined) problems.push(`${id} ${name}: missing`)
      }
    }
    const ids = Object.keys(mappings).map(Number).sort((a, b) => a - b)
    if (ids.length !== n || ids[ids.length - 1] !== n - 1) problems.push(`${ids.length} entries, source ${n}`)
    if (new Set(Object.values(mappings)).size !== ids.length) problems.push('duplicate names')
    report(version, `(b) protocol.json mapper: ${m.what}`, problems, `${n} entries`)
  }
}

/** The entry names of each registry the server sent in configuration, in order. */
function sentRegistries (version) {
  const f = path.join(cacheDir(), version, 'capture.jsonl')
  if (!fs.existsSync(f)) return null
  const packets = readReport(version, 'packets.json').configuration.clientbound
  const id = packets['minecraft:registry_data'].protocol_id
  const p = parser(version, 'configuration', 'toClient')
  const out = {}
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.includes('"configuration"') || !line.includes('"toClient"')) continue
    const r = JSON.parse(line)
    if (r.id !== id) continue
    const body = Buffer.from(r.data, 'base64')
    const data = p.parsePacketBuffer(Buffer.concat([Buffer.from([id]), body])).data.params
    out[stripNs(data.id)] ??= data.entries.map(e => stripNs(e.key))
  }
  return out
}

function checkDataDriven (version, dir) {
  const sent = sentRegistries(version)
  if (!sent) { console.log(`skip ${version} (b) data-driven registries: no capture`); return }
  for (const [file, registry] of [['enchantments', 'enchantment'], ['biomes', 'worldgen/biome']]) {
    const list = sent[registry]
    const mine = readJson(path.join(dir, file + '.json'))
    const problems = []
    if (!list) problems.push(`the capture has no registry_data for ${registry}`)
    else {
      list.forEach((name, id) => {
        const e = mine.find(x => x.id === id)
        if (!e) problems.push(`${name} (${id}): missing`)
        else if (e.name !== name) problems.push(`${id}: ${e.name}, server sent ${name}`)
      })
      if (mine.length !== list.length) problems.push(`${mine.length} entries, server sent ${list.length}`)
    }
    report(version, `(b) ${file}.json`, problems, `against the ${list?.length ?? 0} entries of the server's registry_data`)
  }
}

for (const version of versions) {
  const dir = versionDataDir(version)
  checkPackets(version, dir)
  checkBlocks(version, dir)
  checkRegistry(version, dir, 'items', 'minecraft:item')
  checkRegistry(version, dir, 'entities', 'minecraft:entity_type')
  checkRegistry(version, dir, 'particles', 'minecraft:particle_type')
  // minecraft-data numbers sounds from 1: the protocol sends a sound event's ID plus one.
  checkRegistry(version, dir, 'sounds', 'minecraft:sound_event', 1)
  checkEffects(version, dir)
  checkAttributes(version, dir)
  checkMappers(version, dir)
  checkDataDriven(version, dir)
}
console.log(failures ? `${failures} checks failed` : 'all checks passed')
process.exitCode = failures ? 1 : 0
