// Small builders for protodef types, used by the layouts/<version>.mjs scripts, and the writer
// of layouts/<version>.json.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJson, versionDataDir, writeJson } from '../lib/common.mjs'

/** A container of fields, each { name, type }. */
export const container = (fields) => ['container', fields]

/** An option (a bool, then the value when true). */
export const option = (type) => ['option', type]

/** An array, counted by a prefix type (a string such as 'varint') or by { count }. */
export const array = (count, type) => typeof count === 'string'
  ? ['array', { countType: count, type }]
  : ['array', { ...count, type }]

/** A mapper from `type` to names, given as a list (IDs 0, 1, ...) or an object. */
export function mapper (type, names) {
  const mappings = Array.isArray(names) ? Object.fromEntries(names.map((n, i) => [String(i), n])) : names
  return ['mapper', { type, mappings }]
}

/** A switch on another field; without a default, an unmatched value reads nothing. */
export function sw (compareTo, fields, otherwise) {
  const s = { compareTo, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [String(k), v])) }
  if (otherwise !== undefined) s.default = otherwise
  return ['switch', s]
}

/** Writes layouts/<version>.json. */
export function writeLayout (version, layout) {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), `${version}.json`)
  writeJson(file, layout)
  console.log(`wrote ${path.relative(process.cwd(), file)}`)
}

/** A deep copy of a type from a built version's protocol.json, by path: ['play', 'toClient', 'packet_x'] or ['types', 'X']. */
export function typeOf (version, where) {
  const proto = readJson(path.join(versionDataDir(version), 'protocol.json'))
  const t = where[0] === 'types' ? proto.types[where[1]] : proto[where[0]][where[1]].types[where[2]]
  if (t === undefined) throw new Error(`${version} has no ${where.join('.')}`)
  return structuredClone(t)
}

/** A container with the named fields' types replaced: { fieldName: newType }. */
export function withFields (type, changes) {
  if (type[0] !== 'container') throw new Error('not a container')
  const left = new Set(Object.keys(changes))
  const fields = type[1].map(f => {
    if (!(f.name in changes)) return f
    left.delete(f.name)
    return { ...f, type: changes[f.name] }
  })
  if (left.size) throw new Error(`no field ${[...left].join(', ')}`)
  return ['container', fields]
}

/** A container with a field added before the field named `before` (or at the end without it). */
export function addField (type, field, before) {
  if (type[0] !== 'container') throw new Error('not a container')
  const fields = [...type[1]]
  const at = before === undefined ? fields.length : fields.findIndex(f => f.name === before)
  if (at < 0) throw new Error(`no field ${before}`)
  fields.splice(at, 0, field)
  return ['container', fields]
}
