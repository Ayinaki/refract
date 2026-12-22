// What each client is shown for each block state of a 26.4.1 server, found by playing block updates
// through the engine itself.
import { blockIndex, properties } from './accuracy.js'
import { translate } from './sweep.js'
import { encodeVarInt, framePacket, readVarInt, splitFrames } from './framing.js'
import { loadVersion } from './versions.js'
import { packetTable } from './protocol.js'
import { targetData } from './registry-audit.js'

/** Every block state of the server as one stream of block updates, with the state's ID as X. */
export function everyState () {
  const server = loadVersion(779)
  const source = []
  const input = []
  const update = packetTable(server, 'play', 'toClient').byName.get('block_change')
  for (const block of targetData(server).blockRows) {
    for (let id = block.minStateId; id <= block.maxStateId; id++) {
      source.push({ block, id, props: properties(block, id) })
      const position = Buffer.alloc(8)
      position.writeBigUInt64BE((BigInt(id) << 38n) | 20n)
      input.push(framePacket(update, Buffer.concat([position, encodeVarInt(id)])))
    }
  }
  return { source, stream: Buffer.concat(input) }
}

/** Per state of `everyState`: `{ block, id, props, shown, shownBlock }`, `shown` being name and properties. */
export function standIns (xlate, protocol, { source, stream }) {
  const version = loadVersion(protocol)
  const { blockRows } = targetData(version)
  const { states } = blockIndex(protocol, blockRows)
  const rows = new Map(blockRows.map(b => [b.name, b]))
  const byId = new Map(blockRows.map(b => [b.id, b]))
  const packet = packetTable(version, 'play', 'toClient').byName.get('block_change')
  const frames = splitFrames(translate(xlate, protocol, stream)).filter(p => p.id === packet)
  if (frames.length !== source.length) throw new Error(`${protocol}: expected ${source.length} updates, got ${frames.length}`)
  return frames.map((p, n) => {
    const state = readVarInt(p.payload, p.idSize + 8).value
    const shown = states.get(state)
    return { ...source[n], state, shown, shownBlock: protocol < 393 ? byId.get(state >> 4) : rows.get(shown?.name) }
  })
}
