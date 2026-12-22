// What a number on the wire means, by version: data/semantics read back into plain lists.

import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { PROTOCOLS } from './versions.js'

const read = file => JSON.parse(fs.readFileSync(path.join(repoRoot(), 'data', 'semantics', file), 'utf8'))
const cache = new Map()
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key)
}

/** The value a table that is written once per change has at `protocol`. */
function at (table, protocol) {
  let found = null
  for (const p of Object.keys(table).map(Number).sort((a, b) => a - b)) if (p <= protocol) found = table[p]
  return found
}

/** The constants of an enum in `protocol`, in the order of their numbers, or null. */
export function enumNames (name, protocol) {
  const table = once('enums', () => read('enums.json'))[name]
  if (!table) throw new Error(`no enum ${name} in data/semantics`)
  return at(table, protocol)
}

/** A table of plain constants in `protocol` as `{ number: name }`, or null. */
export function tableNames (name, protocol) {
  const table = once('tables', () => read('tables.json'))[name]
  if (!table) throw new Error(`no table ${name} in data/semantics`)
  return at(table, protocol)
}

/** A registry of `protocol` as a Map from ID to name, or null if that version hasn't got it. */
export function registry (name, protocol) {
  return once(`registry ${name}`, () => {
    const table = once('registries', () => read('registries.json'))[name]
    if (!table) throw new Error(`no registry ${name} in data/semantics`)
    const out = new Map()
    let map = null
    for (const p of PROTOCOLS) {
      const change = table[p]
      if (change === null) map = null
      else if (change?.all) map = new Map(Object.entries(change.all).map(([id, n]) => [Number(id), n]))
      else if (change) {
        const gone = new Set(change.out)
        const list = [...map.values()].filter(n => !gone.has(n))
        // Ascending, so every place counts the ones put in before it.
        for (const id of Object.keys(change.in).map(Number).sort((a, b) => a - b)) list.splice(id, 0, change.in[id])
        map = new Map(list.entries())
      }
      out.set(p, map)
    }
    return out
  }).get(protocol)
}

export const registryNames = () => Object.keys(once('registries', () => read('registries.json')))

/** The names of all block states of `protocol`, 393 or newer, in the order of their numbers. */
export function blockStates (protocol) {
  return once(`states ${protocol}`, () => {
    const properties = once('properties', () => {
      const out = new Map()
      for (const [text, blocks] of Object.entries(read('block_properties.json'))) {
        const props = text.split(';').map(p => { const [k, v] = p.split('='); return [k, v.split(',')] })
        for (const b of blocks) {
          const [, name, from, to] = /^(\S+) (\d+)-(\d*)$/.exec(b)
          if (!out.has(name)) out.set(name, [])
          out.get(name).push({ from: Number(from), to: to ? Number(to) : Infinity, props })
        }
      }
      return out
    })
    const out = []
    for (const name of registry('block', protocol)?.values() ?? []) {
      let states = [[]]
      const props = properties.get(name)?.find(p => protocol >= p.from && protocol <= p.to)?.props ?? []
      for (const [k, values] of props) states = states.flatMap(s => values.map(v => [...s, `${k}=${v}`]))
      for (const s of states) out.push(s.length ? `${name}[${s.sort()}]` : name)
    }
    return out
  })
}

/**
 * The synched data of an entity type in `protocol`, in the order of the indexes, as
 * `[{ index, class, name, serializer, type }]` (`type` is the serializer's number), or null if
 * that version hasn't got the type.
 */
export function entityFields (type, protocol) {
  return once(`entity ${type} ${protocol}`, () => {
    const all = once('entities', () => read('entities.json'))
    const classes = all.types[type] && at(all.types[type], protocol)
    if (classes == null) return null
    const serializers = at(all.serializers, protocol).split(' ')
    const out = []
    for (const c of classes.split(' ')) {
      for (const f of at(all.classes[c], protocol).split(' ')) {
        // 1.8 numbers its values with gaps, so there the number stands beside each.
        const [name, serializer, index] = f.split(':')
        out.push({ index: index === undefined ? out.length : Number(index), class: c, name, serializer, type: serializers.indexOf(serializer) })
      }
    }
    return out
  })
}

export const entityTypes = protocol => Object.entries(once('entities', () => read('entities.json')).types).filter(([, t]) => at(t, protocol)).map(e => e[0])

/** The hit box of an entity type before 1.14, as `[width, height]`, or null. */
export function oldBox (type, protocol) {
  const table = once('entities', () => read('entities.json')).boxes[type]
  return table ? at(table, protocol)?.split(' ').map(Number) ?? null : null
}
