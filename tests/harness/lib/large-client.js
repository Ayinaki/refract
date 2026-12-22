// What a player with large stacks sends, in the format of the player's own version: the stack handed back
// from the creative inventory, a click on it, and a book that is written in.
import { packetTable, parsePacket, serializePacket, withoutPings } from './protocol.js'
import { both, converse, echo, joined, SLOT } from './item-sweep.js'
import { LARGE, page } from './large-server.js'
import { encodeVarInt as varint } from './framing.js'
import { loadVersion } from './versions.js'

const V = loadVersion(779)
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const NONE = protocol => protocol >= 766 ? { itemCount: 0 } : protocol >= 393 ? { present: false } : { blockId: -1 }

// From 1.21.5 the client says of each component of a stack only a number made from it.
const hashed = stack => ({ itemId: stack.itemId, itemCount: stack.itemCount, components: (stack.components ?? []).map(({ type }, i) => ({ type, hash: 1000 + i })), removeComponents: [] })

/** The stack is taken with a click, and the client says what it holds now. */
function click (protocol, stack) {
  const clicked = { windowId: 0, slot: SLOT, mouseButton: 0 }
  if (protocol < 755) return { ...clicked, action: 1, mode: 0, item: stack }
  const empty = protocol >= 770 ? undefined : NONE(protocol)
  return { ...clicked, stateId: 1, mode: 0, changedSlots: [{ location: SLOT, item: empty }], cursorItem: protocol >= 770 ? hashed(stack) : stack }
}

/** The player's book, closed after a change: `[packet, fields]`. A book had 50 pages before 1.14. */
function writing (protocol, version, book) {
  const pages = many(protocol >= 477 ? 100 : 50, page)
  if (protocol >= 756) return ['edit_book', { hand: 0, pages, title: undefined }]
  const nbtData = { type: 'compound', name: '', value: { pages: { type: 'list', value: { type: 'string', value: pages } } } }
  if (protocol >= 393) return ['edit_book', { new_book: { ...book, nbtData }, signing: false, hand: 0 }]
  const slot = serializePacket(version, 'play', 'toServer', 'set_creative_slot', { slot: SLOT, item: { ...book, nbtData } })
  return ['custom_payload', { channel: 'MC|BEdit', data: slot.subarray(1 + 2) }]
}

/**
 * The session of a player on `protocol`: `{ input, cases }`, for xlate's `--bound both`. `cases` is `[{ name, often, at }]`,
 * with the number of the packet in the input.
 */
export function largeClient (xlate, protocol) {
  const version = loadVersion(protocol)
  const join = joined(protocol)
  const down = LARGE.map(([, item]) => [0, serializePacket(V, 'play', 'toClient', 'set_slot', { windowId: 0, stateId: 0, slot: SLOT, item })])
  const got = converse(xlate, protocol, [...join, ...down])
  const cases = []
  const packets = [...join]
  const add = (name, often, payload) => { cases.push({ name, often, at: packets.length }); packets.push([1, payload]) }
  const send = (name, often, packet, fields) => add(name, often, serializePacket(version, 'play', 'toServer', packet, fields))
  const header = varint(packetTable(version, 'play', 'toClient').byName.get('set_slot')).length + (protocol >= 756 ? 4 : 3)
  for (const [i, [name]] of LARGE.entries()) {
    const payload = withoutPings(version, got[join.length + i].client)[0]
    const { data, error } = parsePacket(version, 'play', 'toClient', payload)
    if (error) throw new Error(`${protocol}: ${name}: ${error}`)
    packets.push(down[i])
    add(`${name}, clicked`, true, serializePacket(version, 'play', 'toServer', 'window_click', click(protocol, data.item)))
    packets.push(down[i])
    add(`${name}, in creative mode`, true, echo(protocol, version, payload, header, data.item))
    if (name.includes('being written')) send('a book of 100 pages, closed', false, ...writing(protocol, version, data.item))
  }
  const came = converse(xlate, protocol, packets)
  for (const { name, at } of cases) if (!came[at].server.length) throw new Error(`${protocol}: nothing reaches the server of ${name}`)
  return { input: Buffer.concat(packets.map(([way, payload]) => both(way, payload))), cases }
}
