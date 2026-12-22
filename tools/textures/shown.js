// What a client with the pack gets in place of what, read back from the table the engine has.
import fs from 'node:fs'
import { stateOf } from './data.js'

const TABLE = new URL('../../engine/gen/looks.bin', import.meta.url)

/**
 * The block states of the pack for `protocol`, as pairs of 26.4's IDs: `looks` are newer blocks, each with
 * the state it borrows, and `real` are states that lent theirs, each with the one that looks the same.
 */
export function shownOn (protocol, table = fs.readFileSync(TABLE)) {
  let at = 9
  const varint = () => { let n = 0; for (let i = 0; ; i += 7) { const b = table[at++]; n |= (b & 127) << i; if (b < 128) return n } }
  for (let packs = varint(); packs > 0; packs--) {
    const length = varint()
    const next = at + length
    const protocols = Array.from({ length: varint() }, varint)
    if (!protocols.includes(protocol)) { at = next; continue }
    at += 20
    varint()
    for (let turns = varint(); turns > 0; turns--) { varint(); varint() }
    at += 5
    for (let items = varint(); items > 0; items--) { varint(); varint() }
    const pairs = []
    let first = 0
    for (let runs = varint(); runs > 0; runs--) {
      first += varint()
      const [count, target, step] = [varint(), varint(), varint()]
      for (let i = 0; i < count; i++) pairs.push([first + i, target + i * step])
    }
    const lent = new Set(pairs.map(p => p[0]))
    return { looks: pairs.filter(p => lent.has(p[1])), real: pairs.filter(p => !lent.has(p[1])) }
  }
  return { looks: [], real: [] }
}

/** State `id` of 26.4 as a command has it: `oak_log[axis=x]`. */
export function stateText (id) {
  const [name, props] = stateOf(id)
  const list = Object.entries(props).map(p => p.join('='))
  return list.length ? `${name}[${list}]` : name
}
