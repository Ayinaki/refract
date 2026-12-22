// Send one real set_slot per non-air server item through the entire chain.
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'
import { packetTable, parsePacket, withoutPings } from '../lib/protocol.js'
import { encodeVarInt, framePacket, splitFrames } from '../lib/framing.js'
import { targetData } from '../lib/registry-audit.js'
import { itemIndex, itemProblem } from '../lib/accuracy.js'
import { translate } from '../lib/sweep.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: items.js path/to/xlate [clients ...]')
const server = loadVersion(779)
const packet = packetTable(server, 'play', 'toClient').byName.get('set_slot')
const cases = targetData(server).itemRows.filter(row => row.name !== 'air').map((row, i) => ({
  name: row.name, id: row.id, count: Math.min(3, row.stackSize), slot: 9 + i % 36
}))
const input = Buffer.concat(cases.map(({ id, count, slot }) => framePacket(packet, Buffer.concat([
  // Player inventory, revision 1, big-endian slot, count, ID, no component patch.
  Buffer.from([0, 1, 0, slot, count]), encodeVarInt(id), Buffer.from([0, 0])
]))))
for (const protocol of clients.length ? clients.map(toProtocol) : PROTOCOLS) {
  const version = loadVersion(protocol)
  const registry = itemIndex(protocol, targetData(version).itemRows)
  const frames = withoutPings(version, splitFrames(translate(xlate, protocol, input)).map(f => f.payload))
  if (frames.length !== cases.length) throw new Error(protocol + ': expected ' + cases.length + ' slots, got ' + frames.length)
  const errors = []
  for (const [index, frame] of frames.entries()) {
    const source = cases[index]
    const r = parsePacket(version, 'play', 'toClient', frame)
    if (!r.consumed || r.name !== 'set_slot' || r.data.windowId !== 0 || r.data.slot !== source.slot) {
      throw new Error(protocol + ' ' + source.name + ': ' + (r.error || 'wrong packet, window or slot'))
    }
    const problem = itemProblem(protocol, source, r.data.item, registry)
    if (problem) errors.push({ name: source.name, problem })
  }
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 4)))
    process.exitCode = 1
  } else console.log(protocol, frames.length, 'PASS')
}
