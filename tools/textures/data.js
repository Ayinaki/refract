// The blocks and items of the version Refract translates from.
import fs from 'node:fs'

const read = name => JSON.parse(fs.readFileSync(new URL(`../../data/supplement/pc/26.4/${name}`, import.meta.url), 'utf8'))
const blocks = new Map(read('blocks.json').map(b => [b.name, b]))
export const items = new Map(read('items.json').map(i => [i.name, i]))

export function itemId (name) {
  if (!items.has(name)) throw new Error(`26.4 has no item ${name}`)
  return items.get(name).id
}

const valuesOf = p => p.type === 'bool' ? ['true', 'false'] : p.values.map(String)

/** The states of a block that have `wanted`, as [ID, properties]. */
export function statesOf (name, wanted) {
  const block = blocks.get(name)
  if (!block) throw new Error(`26.4 has no block ${name}`)
  for (const [key, value] of Object.entries(wanted)) {
    const p = block.states.find(s => s.name === key)
    if (!p || !valuesOf(p).includes(value)) throw new Error(`${name} has no ${key}=${value}`)
  }
  const out = []
  for (let id = block.minStateId; id <= block.maxStateId; id++) {
    let rest = id - block.minStateId
    const props = {}
    for (const p of [...block.states].reverse()) {
      const values = valuesOf(p)
      props[p.name] = values[rest % values.length]
      rest = Math.floor(rest / values.length)
    }
    if (Object.entries(wanted).every(([k, v]) => props[k] === v)) out.push([id, props])
  }
  return out
}
