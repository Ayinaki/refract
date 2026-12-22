// Reads engine/mappings/mappings.bin (docs/dev/MAPPINGS.md has the format).
import fs from 'node:fs'

const data = fs.readFileSync(new URL('../../engine/mappings/mappings.bin', import.meta.url))
let at = 0
function varint () {
  let value = 0
  for (let shift = 0; ; shift += 7) {
    const byte = data[at++]
    value |= (byte & 127) << shift
    if (byte < 128) return value
  }
}
const list = read => Array.from({ length: varint() }, read)

at = 5
const registries = list(() => { const length = varint(); at += length; return data.toString('latin1', at - length, at) })
const protocols = list(varint)
const entries = list(() => ({ lo: protocols[varint()], registry: registries[data[at++]], down: data[at++] === 1, size: varint(), _: varint(), offset: varint(), length: varint() }))
const start = at

function table (entry) {
  const out = []
  at = start + entry.offset
  const end = at + entry.length
  while (at < end) {
    const head = varint(); const stop = out.length + (head >>> 1); const v = varint()
    const delta = v & 1 ? -(v >>> 1) - 1 : v >>> 1
    while (out.length < stop) out.push(head & 1 ? v : out.length + delta)
  }
  return out
}

function compose (client, registry, down) {
  // 1.13.1 has the blocks and items of 1.13.2, but the tables have those of 1.13 for it: the engine uses the ones
  // of 401 to 404 a step further down (docs/steps/notes/s393_401.md).
  if (client === 401) client = 404
  const steps = protocols.filter(p => p >= client && p < 778).sort((a, b) => down ? b - a : a - b)
  let out
  for (const lo of steps) {
    const step = table(entries.find(e => e.lo === lo && e.registry === registry && e.down === down))
    out = out ? out.map(id => step[id]) : step
  }
  return out
}

/** What each block state or item (`registry`) of 26.4 is on `client`, by the steps' tables. */
export const below = (client, registry = 'block_state') => compose(client, registry, true)

/** What each block state or item of `client` is on 26.4. */
export const above = (client, registry = 'block_state') => compose(client, registry, false)
