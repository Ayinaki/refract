// Looks a finished pack through the way the game it is for reads it: everything a file names must be in
// the pack or in the client, in a form that client knows. It only reads the zip, so it also finds what
// the rest of the tool got wrong.
import { SINCE } from './files.js'

/** The first protocol that turns a model's element by any angle, and not just by steps of 22.5. */
const ANY_ANGLE = 776

const spread = name => name.includes(':') ? name.split(':') : ['minecraft', name]

/** What is wrong with `pack`, a jar.js `Jar` of the finished zip, on top of `client`. */
export function faults (pack, client, protocol) {
  const out = []
  const has = path => pack.files.has(path) || client.files.has(path)
  const made = recolored(client)
  const need = (path, name, folder, end) => {
    const [space, rest] = spread(name)
    if (folder === 'textures' && made.has(rest)) return
    if (!has(`assets/${space}/${folder}/${rest}${end}`)) out.push(`${path} names ${name}, which is nowhere`)
  }
  const model = (path, name) => { if (!/^(minecraft:)?builtin\//.test(name)) need(path, name, 'models', '.json') }
  for (const [path] of pack.files) {
    const bytes = pack.readPath(path)
    if (path.endsWith('.png')) {
      const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
      if (width !== height && !path.includes('/entity/') && !has(`${path}.mcmeta`)) out.push(`${path} is ${width} by ${height}, and doesn't move`)
      continue
    }
    let json
    try {
      json = JSON.parse(bytes)
    } catch (e) {
      out.push(`${path}: ${e.message}`)
      continue
    }
    if (path.includes('/models/')) {
      if (json.parent) model(path, json.parent)
      for (const o of json.overrides ?? []) model(path, o.model)
      for (const [key, t] of Object.entries(json.textures ?? {})) {
        if (typeof t !== 'string' && protocol < SINCE.sprites) out.push(`${path}: ${key} is no text`)
        const name = t.sprite ?? t
        if (!name.startsWith('#')) need(path, name, 'textures', '.png')
      }
      for (const e of json.elements ?? []) {
        if (e.shade_direction_override && protocol < SINCE.shade) out.push(`${path}: its light is written the new way`)
        if ([...e.from, ...e.to].some(v => v < -16 || v > 32)) out.push(`${path}: an element is too large`)
        const { angle, axis } = e.rotation ?? { angle: 0, axis: 'x' }
        if (protocol < ANY_ANGLE && (!axis || angle % 22.5 !== 0 || Math.abs(angle) > 45)) out.push(`${path}: an element is turned by ${angle}`)
        for (const f of Object.values(e.faces)) if (!f.texture) out.push(`${path}: a face has no texture`)
      }
    } else if (path.includes('/items/')) {
      walk(json, (key, value) => { if (key === 'model' || key === 'base') model(path, value) })
      if (protocol < SINCE.shelf && JSON.stringify(json).includes('"on_shelf"')) out.push(`${path} says how it lies on a shelf`)
    } else if (path.includes('/blockstates/')) {
      walk(json, (key, value) => { if (key === 'model') model(path, protocol < 393 ? value.replace(/^(\w+:)?/, '$1block/') : value) })
    }
  }
  return out
}

// The pictures the game makes itself by giving one of its own other colors: armor trims.
function recolored (client) {
  const names = new Set()
  for (const [path] of client.files) {
    if (!/^assets\/minecraft\/atlases\/.*\.json$/.test(path)) continue
    for (const { textures = [], permutations = {}, separator = '_' } of JSON.parse(client.readPath(path)).sources) {
      for (const t of textures) for (const p of Object.keys(permutations)) names.add(`${spread(t)[1]}${separator}${p}`)
    }
  }
  return names
}

// Every text in `json` with its key.
function walk (json, tell) {
  for (const [key, value] of Object.entries(json ?? {})) {
    if (typeof value === 'string') tell(key, value)
    else if (value && typeof value === 'object') walk(value, tell)
  }
}
