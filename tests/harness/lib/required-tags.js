// The tags a client's own code names (`BlockTags` and the like). From 1.16.2 to 1.18.1 a client compares
// them with the server's `tags` and disconnects with "Incomplete server tags" when one is missing. 1.16
// and 1.16.1 have the same lists but join without checking. required-tags.json has the names per
// protocol, read from the string constants of the client jars' tag classes. No packet schema knows them.
import fs from 'node:fs'
import { capturedPackets } from './fixtures.js'
import { framePacket, readVarInt } from './framing.js'
import { packetTable } from './protocol.js'
import { loadVersion } from './versions.js'

const REQUIRED = JSON.parse(fs.readFileSync(new URL('./required-tags.json', import.meta.url)))
const key = name => name.includes(':') ? name : 'minecraft:' + name

const REFUSES_FROM = 751

/** Whether a client of `protocol` disconnects when one of its tags is missing. */
export const refusesMissingTags = protocol => protocol >= REFUSES_FROM && requiredTags(protocol) !== null

/** The tag names the code of `protocol` has, by registry, or null if they aren't listed here. */
export function requiredTags (protocol) {
  const row = REQUIRED.find(r => protocol >= r.from && protocol <= r.to)
  if (!row) return null
  return new Map(Object.entries(row.tags).map(([registry, names]) => [key(registry), names.split(' ').map(key)]))
}

/** A parsed `tags` packet as one map per registry, from a tag's name to its members' IDs. */
export function tagGroups (data) {
  const groups = data.tags
    ? data.tags.map(g => [key(g.tagType), g.tags])
    : [['block', data.blockTags], ['item', data.itemTags], ['fluid', data.fluidTags], ['entity_type', data.entityTags]]
        .filter(([, tags]) => tags).map(([k, tags]) => [key(k), tags])
  return new Map(groups.map(([registry, tags]) => [registry, new Map(tags.map(t => [key(t.tagName), t.entries]))]))
}

/** The tags a client of `protocol` lacks, as a refusing one names them in its log: `registry tag`. */
export function missingTags (protocol, data) {
  const required = requiredTags(protocol)
  if (!required) return []
  const groups = tagGroups(data)
  return [...required].flatMap(([registry, names]) =>
    names.filter(name => !groups.get(registry)?.has(name)).map(name => `${registry} ${name}`))
}

/** Calcite's own tags, from the committed 26.4.1 capture, as the packet a server sends in play. */
export function capturedTags () {
  const server = loadVersion(779)
  const id = packetTable(server, 'configuration', 'toClient').byName.get('tags')
  for (const { payload } of capturedPackets(779, 'configuration', 'toClient')) {
    const head = readVarInt(payload)
    if (head.value === id) return framePacket(packetTable(server, 'play', 'toClient').byName.get('tags'), payload.subarray(head.size))
  }
  throw new Error('the 26.4.1 capture has no tags')
}
