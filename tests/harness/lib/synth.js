// A seeded, deterministic generator of packets from a version's protocol.json schema.
//
// It walks the protodef type of a packet and makes a value for it: small numbers, short strings,
// short arrays, and for every switch a discriminator it can take. The value is serialized with
// the same codecs `validate` uses and then parsed back; only a packet that parses back completely
// is kept. Packets are structurally valid and semantically random: IDs need not name real blocks,
// strings need not be valid JSON or identifiers. They exercise layout, not meaning.

import { packetTable, serializePacket, parsePacket } from './protocol.js'

/** SplitMix32-style generator: the same seed gives the same numbers on every machine. */
export function rng (seed) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x9e3779b9) >>> 0
    let z = s
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0
    return (z ^ (z >>> 16)) >>> 0
  }
  return {
    u32: next,
    int: (lo, hi) => lo + (next() % (hi - lo + 1)),
    chance: (p) => next() / 0x100000000 < p,
    pick: (arr) => arr[next() % arr.length]
  }
}

/** FNV-1a over a string, for deriving per-packet seeds. */
export function hash32 (str) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

const MAX_DEPTH = 7
const WORDS = ['a', 'stone', 'minecraft:stone', 'refract', 'x', 'test', 'minecraft:overworld', '']

class Gen {
  constructor (types, r) {
    this.types = types
    this.r = r
  }

  // Substitutes "$name" strings in a parametrized type's definition with the call's arguments.
  subst (def, args) {
    if (typeof def === 'string') return def.startsWith('$') && def.slice(1) in args ? args[def.slice(1)] : def
    if (Array.isArray(def)) return def.map(d => this.subst(d, args))
    if (def && typeof def === 'object') {
      const o = {}
      for (const [k, v] of Object.entries(def)) o[k] = this.subst(v, args)
      return o
    }
    return def
  }

  resolvePath (scope, path) {
    let s = scope
    const parts = String(path).split('/')
    let i = 0
    while (parts[i] === '..') { s = s?.parent; i++ }
    let v = s?.obj
    for (; i < parts.length; i++) v = v == null ? undefined : v[parts[i]]
    return v
  }

  setPath (scope, path, value) {
    let s = scope
    const parts = String(path).split('/')
    let i = 0
    while (parts[i] === '..') { s = s?.parent; i++ }
    if (!s) return
    let o = s.obj
    for (; i < parts.length - 1; i++) o = o?.[parts[i]]
    if (o) o[parts[parts.length - 1]] = value
  }

  // Switch keys that refer to a field of the container being built, found by walking a sibling's
  // inline type. `level` counts containers entered below the one being built.
  collectRefs (type, level, out, seen = 0) {
    if (seen > 6 || type == null) return
    if (typeof type === 'string') return
    if (!Array.isArray(type)) return
    const [name, args] = type
    if (name === 'switch') {
      if (args.compareTo) {
        const parts = String(args.compareTo).split('/')
        let ups = 0
        while (parts[ups] === '..') ups++
        if (ups === level && parts.length - ups === 1) {
          const f = parts[ups]
          const e = out.get(f) ?? { keys: new Set(), hasDefault: false }
          for (const k of Object.keys(args.fields || {})) e.keys.add(k)
          if (args.default !== undefined && args.default !== 'void') e.hasDefault = true
          out.set(f, e)
        }
      }
      for (const t of Object.values(args.fields || {})) this.collectRefs(t, level, out, seen + 1)
      if (args.default) this.collectRefs(args.default, level, out, seen + 1)
    } else if (name === 'container') {
      for (const f of args) this.collectRefs(f.type, f.anon ? level : level + 1, out, seen + 1)
    } else if (name === 'option') {
      this.collectRefs(args, level, out, seen + 1)
    } else if (name === 'array') {
      this.collectRefs(args.type, level, out, seen + 1)
    } else if (this.types[name] && args && typeof args === 'object') {
      this.collectRefs(this.subst(this.types[name], args), level, out, seen + 1)
    }
  }

  // The base of a type once named, non-parametrized aliases are followed.
  baseOf (type, depth = 0) {
    if (depth > 10) return type
    if (typeof type === 'string' && this.types[type] && this.types[type] !== 'native') return this.baseOf(this.types[type], depth + 1)
    return type
  }

  // A value for a field some switch looks at: one of the switch's keys, as the field's type
  // carries it.
  discriminator (type, keys, scope, depth) {
    const base = this.baseOf(type)
    const k = this.r.pick([...keys])
    const name = Array.isArray(base) ? base[0] : base
    if (name === 'mapper') return k
    if (name === 'bool') return k === 'true'
    if (['pstring', 'string'].includes(name) || (Array.isArray(base) && base[0] === 'pstring')) return k
    if (/^-?\d+$/.test(k)) return Number(k)
    if (k === 'true' || k === 'false') return k === 'true'
    return this.gen(type, scope, depth)
  }

  int (lo, hi) { return this.r.int(lo, hi) }

  gen (type, scope, depth = 0) {
    if (typeof type === 'string') {
      switch (type) {
        case 'void': return undefined
        case 'bool': return this.r.chance(0.5)
        case 'i8': case 'u8': case 'i16': case 'u16': case 'i32': case 'u32':
        case 'varint': case 'varlong': case 'li8': case 'lu8': case 'li16': case 'lu16': case 'li32': case 'lu32':
          return this.int(0, 15)
        case 'i64': case 'u64': case 'li64': case 'lu64': return BigInt(this.int(0, 1000))
        case 'f32': case 'f64': case 'lf32': case 'lf64': return this.int(-64, 64) / 4
        case 'UUID': {
          const h = []
          for (let i = 0; i < 4; i++) h.push(this.r.u32().toString(16).padStart(8, '0'))
          const s = h.join('')
          return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
        }
        case 'restBuffer': return Buffer.from(Array.from({ length: this.int(0, 4) }, () => this.int(0, 255)))
        case 'nbt': return this.nbt(true)
        case 'anonymousNbt': return this.nbt(false)
        case 'optionalNbt': return this.r.chance(0.3) ? undefined : this.nbt(true)
        case 'anonOptionalNbt': return this.r.chance(0.3) ? undefined : this.nbt(false)
        case 'lpVec3': return this.r.chance(0.3) ? { x: 0, y: 0, z: 0 } : { x: this.int(-4, 4) / 2, y: this.int(-4, 4) / 2, z: this.int(-4, 4) / 2 }
        case 'string': return this.r.pick(WORDS)
      }
      const def = this.types[type]
      if (def === undefined) throw new Error(`no type ${type}`)
      if (def === 'native') throw new Error(`no generator for native type ${type}`)
      return this.gen(def, { parent: null, obj: {} }, depth + 1)
    }
    const [name, args] = type
    switch (name) {
      case 'container': return this.container(args, scope, depth)
      case 'switch': {
        let v = args.compareToValue !== undefined ? args.compareToValue : this.resolvePath(scope, args.compareTo)
        if (typeof v === 'bigint') v = v.toString()
        const branch = args.fields?.[String(v)] ?? args.default ?? 'void'
        return this.gen(branch, scope, depth)
      }
      case 'option': return (depth > MAX_DEPTH || this.r.chance(0.4)) ? undefined : this.gen(args, scope, depth + 1)
      case 'array': {
        let n
        if (typeof args.count === 'number') n = args.count
        else n = depth > MAX_DEPTH ? 0 : this.int(0, 3)
        const arr = []
        for (let i = 0; i < n; i++) arr.push(this.gen(args.type, { parent: scope, obj: {} }, depth + 1))
        if (typeof args.count === 'string') this.setPath(scope, args.count, n)
        return arr
      }
      case 'count': return undefined
      case 'mapper': {
        const vals = Object.values(args.mappings)
        return this.r.pick(vals)
      }
      case 'pstring': return this.r.pick(WORDS)
      case 'buffer': {
        const n = typeof args.count === 'number' ? args.count : this.int(0, 8)
        const b = Buffer.from(Array.from({ length: n }, () => this.int(0, 255)))
        if (typeof args.count === 'string') this.setPath(scope, args.count, n)
        return b
      }
      case 'bitfield': {
        const o = {}
        for (const f of args) {
          const max = f.signed ? Math.min(2 ** (f.size - 1) - 1, 15) : Math.min(2 ** f.size - 1, 15)
          o[f.name] = this.int(0, max)
        }
        return o
      }
      case 'bitflags': {
        const o = { _value: 0 }
        const names = Array.isArray(args.flags) ? args.flags : Object.keys(args.flags)
        for (const n of names) o[n] = this.r.chance(0.5)
        return o
      }
      case 'entityMetadataLoop': {
        const n = depth > MAX_DEPTH ? 0 : this.int(0, 3)
        return Array.from({ length: n }, () => this.gen(args.type, { parent: scope, obj: {} }, depth + 1))
      }
      case 'topBitSetTerminatedArray': {
        const n = this.int(1, 3)
        return Array.from({ length: n }, () => this.gen(args.type, { parent: scope, obj: {} }, depth + 1))
      }
      case 'registryEntryHolder':
        if (depth > MAX_DEPTH || this.r.chance(0.7)) return { [args.baseName]: this.int(0, 15) }
        return { [args.otherwise.name]: this.gen(args.otherwise.type, scope, depth + 1) }
      case 'registryEntryHolderSet':
        if (this.r.chance(0.5)) return { [args.base.name]: this.gen(args.base.type, scope, depth + 1) }
        return { [args.otherwise.name]: Array.from({ length: this.int(0, 3) }, () => this.gen(args.otherwise.type, scope, depth + 1)) }
      case 'optionalNbtType': return this.r.chance(0.3) ? undefined : this.gen(args.tagType, scope, depth + 1)
    }
    const def = this.types[name]
    if (def === undefined) throw new Error(`no type ${name}`)
    if (def === 'native') throw new Error(`no generator for native type ${name}`)
    return this.gen(this.subst(def, args || {}), scope, depth + 1)
  }

  container (fields, scope, depth) {
    const obj = {}
    const me = { parent: scope, obj }
    const refs = new Map()
    for (const f of fields) this.collectRefs(f.type, f.anon ? 0 : 1, refs)
    for (const f of fields) {
      if (f.anon) {
        // An anonymous field's own fields land in this object.
        const inner = this.gen(f.type, me, depth + 1)
        if (inner && typeof inner === 'object' && !Array.isArray(inner) && !Buffer.isBuffer(inner)) Object.assign(obj, inner)
        continue
      }
      const ref = refs.get(f.name)
      let v
      if (ref && ref.keys.size > 0 && (!ref.hasDefault || this.r.chance(0.85))) v = this.discriminator(f.type, ref.keys, me, depth + 1)
      else v = this.gen(f.type, me, depth + 1)
      if (v !== undefined) obj[f.name] = v
      else if (!(f.name in obj)) obj[f.name] = undefined
    }
    return obj
  }

  nbt (named) {
    const value = {}
    const n = this.int(0, 3)
    for (let i = 0; i < n; i++) {
      const k = this.r.pick(['a', 'b', 'id', 'Count', 'name'])
      value[k] = this.r.chance(0.5) ? { type: 'int', value: this.int(0, 100) } : { type: 'string', value: this.r.pick(WORDS) }
    }
    return named ? { type: 'compound', name: '', value } : { type: 'compound', value }
  }
}

/**
 * Makes one packet of `name`. Returns `{ name, id, payload, attempts }` or
 * `{ name, error, attempts }` when no value that parses back was found.
 */
export function synthPacket (versionData, state, direction, name, seed, { attempts = 24 } = {}) {
  const table = packetTable(versionData, state, direction)
  const types = { ...versionData.protocolJson.types, ...table.types }
  const bodyType = table.paramTypes.get(name)
  if (bodyType === undefined) return { name, error: `no body type for ${name}`, attempts: 0 }
  let lastError = null
  for (let a = 0; a < attempts; a++) {
    const r = rng(hash32(`${seed}:${versionData.protocol}:${state}:${direction}:${name}:${a}`))
    const g = new Gen(types, r)
    let payload
    try {
      const params = g.gen(bodyType, { parent: null, obj: {} }, 0)
      payload = serializePacket(versionData, state, direction, name, params)
    } catch (e) {
      lastError = `serialize: ${e.message}`
      continue
    }
    const back = parsePacket(versionData, state, direction, payload)
    if (back.parsed && back.consumed) return { name, id: table.byName.get(name), payload, attempts: a + 1 }
    lastError = `parse back: ${back.error}`
  }
  return { name, error: lastError, attempts }
}

/** One packet of every type in a state and direction, in ID order. */
export function synthAll (versionData, state, direction, seed, { perPacket = 1 } = {}) {
  const table = packetTable(versionData, state, direction)
  const packets = []
  const failures = []
  const ids = [...table.byId.keys()].sort((a, b) => a - b)
  for (let k = 0; k < perPacket; k++) {
    for (const id of ids) {
      const name = table.byId.get(id)
      const p = synthPacket(versionData, state, direction, name, `${seed}/${k}`)
      if (p.payload) packets.push(p)
      else failures.push({ name, error: p.error })
    }
  }
  return { packets, failures }
}
