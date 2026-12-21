// Replay each native block state as a single-block update through the actual plugin engine.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { encodeVarInt, framePacket, readVarInt, splitFrames } from '../lib/framing.js'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'
import { packetTable } from '../lib/protocol.js'
import { targetData } from '../lib/registry-audit.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: block-states.js path/to/xlate [clients ...]')
const server = loadVersion(779)
const registry = JSON.parse(fs.readFileSync(path.join(server.dataDir, 'blocks.json'), 'utf8'))
const source = []
const input = []
const update = packetTable(server, 'play', 'toClient').byName.get('block_change')
for (const block of registry) {
  for (let id = block.minStateId; id <= block.maxStateId; id++) {
    source.push({ name: block.name, id })
    // Set X to the source ID. Its 26 high bits survive both position layouts,
    // so a missing, duplicate or reordered update cannot pass as another state.
    const position = Buffer.alloc(8)
    position.writeBigUInt64BE((BigInt(id) << 38n) | 20n)
    input.push(framePacket(update, Buffer.concat([position, encodeVarInt(id)])))
  }
}
const stream = Buffer.concat(input)
const air = new Set(['air', 'void_air', 'cave_air'])
const protocols = clients.length ? clients.map(toProtocol) : PROTOCOLS
for (const protocol of protocols) {
  const version = loadVersion(protocol)
  const { states, airStates } = targetData(version)
  const packet = packetTable(version, 'play', 'toClient').byName.get('block_change')
  let output = stream
  if (protocol !== 779) {
    const args = ['--server', '779', '--client', String(protocol), '--state', 'play', '--bound', 'clientbound', '--strict']
    const run = spawnSync(xlate, args, { input: stream, maxBuffer: 16 * 1024 * 1024 })
    if (run.error) throw run.error
    if (run.status !== 0) throw new Error(protocol + ': ' + run.stderr.toString().slice(0, 300))
    output = run.stdout
  }
  // Numeric clients get extra tile updates for flower pots, banners and skulls.
  const tile = packetTable(version, 'play', 'toClient').byName.get('tile_entity_data')
  const frames = splitFrames(output).filter(p => p.id !== tile)
  if (frames.length !== source.length) throw new Error(protocol + ': expected ' + source.length + ' updates, got ' + frames.length)
  const errors = []
  for (const [index, p] of frames.entries()) {
    const offset = p.idSize + 8 // packed position
    const state = readVarInt(p.payload, offset)
    if (p.id !== packet || !state || offset + state.size !== p.payload.length) throw new Error('Malformed update for ' + protocol)
    const { name, id } = source[index]
    const x = Number(p.payload.readBigUInt64BE(p.idSize) >> 38n)
    if (x !== id) throw new Error(`Protocol ${protocol} sent X=${x} for state ${id}`)
    if (!states.has(state.value) || airStates.has(state.value) !== air.has(name)) {
      errors.push({ protocol, name, id, target: state.value })
    }
  }
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 3)))
    process.exitCode = 1
  } else console.log(protocol, frames.length, 'PASS')
}
