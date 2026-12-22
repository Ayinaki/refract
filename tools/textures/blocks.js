// The blocks of one version's pack: which states they go on, and the files that give those their looks.
import { carriers, idle } from './carriers.js'
import { stateOf } from './data.js'
import { bare, lastOf, resolve, text, tint } from './files.js'
import { match, prepare } from './match.js'
import { drawings, holed, locks } from './states.js'
import { COLORS, tintOf } from './tint.js'
import { inOrder, wanted } from './wanted.js'

/** The protocols that first read a form of model or blockstate that older games fail on. */
const SINCE = {
  // A model turned around the z axis in a blockstates file.
  z: 778,
  // Parts turned by any angle, and around several axes at once.
  turns: 776
}

/**
 * What `version` shows of the blocks it lacks. `newest` and `client` are { jar, facts }, `list` the
 * version's blocks as minecraft-data has them, `down` and `up` its mappings, and `often` what `met` gives.
 * Returns match.js's answer, and the block states a client with the pack gets as others (`pairs`).
 */
export function chooseBlocks ({ newest, client, list, protocol, down, up, often }) {
  const { spare, states } = carriers(client.jar, client.facts, list)
  // A state the mappings never give, or give as another, is no use.
  const usable = spare.filter(s => down[up[s.id]] === s.id && down[up[s.to]] === s.to)
  const now = look => states[down[look.states[0]]]
  const missing = inOrder(wanted(newest.jar, newest.facts, down, up, idle).map(prepare), often)
  const right = alreadyRight(newest.jar, client.jar, now, up)
  for (const b of missing) {
    if (b.looks.every(l => right(b, l))) b.why = 'same'
    else if (!b.why && b.looks.some(l => !reads(newest.jar, l, protocol))) b.why = 'unread'
  }
  const found = match(missing, usable, now, protocol)
  return { ...found, spare: usable, states, missing, pairs: pairsOf(found.shown, down, up) }
}

// Whether a look is what the client draws of the stand-in anyway: a cauldron of water where water has no
// cauldron of its own yet, or copper with wax where it is known without.
function alreadyRight (newest, client, now, up) {
  const [theirs, its] = [drawings(newest, true), drawings(client, true)]
  return (block, look) => {
    const drawn = theirs(block.name, look.props)
    const { id, block: name, props } = now(look)
    return drawn !== null && (drawn === its(name, props) || drawn === theirs(...stateOf(up[id])))
  }
}

// Whether the game of `protocol` can read what draws a look.
function reads (jar, look, protocol) {
  return look.parts.flat().every(({ model, x, y, uvlock, weight, ...rest }) => {
    if (Object.keys(rest).some(k => k !== 'z' || protocol < SINCE.z)) return false
    return protocol >= SINCE.turns || (resolve(jar, model).elements ?? []).every(({ rotation: r }) => !r || (r.axis && r.angle % 22.5 === 0 && Math.abs(r.angle) <= 45))
  })
}

// Pairs of the newest version's state IDs. A look goes as its carrier, and whatever else would end up
// on that carrier goes as the carrier's twin.
function pairsOf (shown, down, up) {
  const map = new Map()
  const taken = new Map()
  for (const { looks } of shown) {
    for (const { look, carrier } of looks) {
      taken.set(carrier.id, carrier)
      for (const id of look.states) map.set(id, up[carrier.id])
    }
  }
  for (const [id, end] of down.entries()) {
    if (taken.has(end) && !map.has(id)) map.set(id, up[taken.get(end).to])
  }
  return [...map].sort((a, b) => a[0] - b[0])
}

const keyOf = props => Object.entries(props).map(p => p.join('=')).join(',')

/** Puts the files for `shown` in the pack: the models, and for each block with carriers what they show. */
export function dressBlocks (files, shown) {
  const own = new Map()
  for (const { block, looks } of shown) {
    for (const { look, carrier, how } of looks) {
      const parts = look.parts.length ? look.parts : [{ model: nothing(files) }]
      const color = look.shape.tinted && tintOf(block.name, block.facts)
      const colored = color && !carrier.facts.tinted && color
      const bleached = look.shape.tinted && !color && carrier.facts.tinted
      const dress = model => colored ? painted(files, model, colored) : bleached ? files.untinted(model) : named(files, model)
      const drawn = parts.map(p => {
        const all = [p].flat().map(({ model, ...turned }) => {
          const { uvlock, ...free } = turned
          return how === 'pieces' ? { model: inPieces(files, model, colored, bleached, uvlock && free), ...free } : { model: dress(model), ...turned }
        })
        return all.length > 1 ? all : all[0]
      })
      if (!own.has(carrier.block)) own.set(carrier.block, new Map())
      const said = own.get(carrier.block)
      if (said.has(carrier) && JSON.stringify(said.get(carrier)) !== JSON.stringify(drawn)) throw new Error(`two looks on ${carrier.block} ${keyOf(carrier.props)}`)
      said.set(carrier, drawn)
    }
  }
  for (const [name, said] of own) files.put(`assets/minecraft/blockstates/${name}.json`, text(stateFile(files, name, said)))
}

// The game takes each state from the topmost pack that says something of it, so a file needs the
// carriers only. But parts to put together are for all states of a block or for none: with those, the
// file repeats what the client says of the others, and the game goes by that first.
function stateFile (files, name, said) {
  const states = [...said].sort((a, b) => a[0].id - b[0].id)
  const variants = {}
  const multipart = []
  for (const [{ props }, parts] of states) {
    if (parts.length === 1) variants[keyOf(props)] = parts[0]
    else for (const apply of parts) multipart.push({ when: props, apply })
  }
  if (!multipart.length) return { variants }
  const file = files.client.json(`blockstates/${name}.json`)
  if (!file.variants) throw new Error(`${name} is made of parts already`)
  return { variants: { ...others(file.variants, states.map(([c]) => c)), ...variants }, multipart }
}

// The client's own `variants` for the states that aren't in `taken`, each state by its full name where one
// line of the file covers states of both kinds.
function others (variants, taken) {
  const out = {}
  const every = taken[0].all
  const busy = new Set(taken.map(c => keyOf(c.props)))
  for (const [key, look] of Object.entries(variants)) {
    const wanted = key ? key.split(',').map(p => p.split('=')) : []
    const those = every.filter(props => wanted.every(([k, v]) => props[k] === v))
    const free = those.filter(props => !busy.has(keyOf(props)))
    if (free.length === those.length) out[key] = look
    else for (const props of free) out[keyOf(props)] = look
  }
  return out
}

function named (files, model) {
  files.model(model)
  return `minecraft:${bare(model)}`
}

// The keys of a model's pictures that the game colors by the biome.
function gray ({ elements = [], textures }) {
  return new Set(elements.flatMap(e => Object.values(e.faces)).filter(f => f.tintindex !== undefined).map(f => lastOf(textures, f.texture.slice(1))))
}

// The picture `name` painted in one color.
function paint (files, name, kind) {
  const picture = `${name}_${kind}`
  files.put(`assets/refract/textures/${picture}.png`, tint(`textures/${name}.png`, COLORS[kind]))
  return `refract:${picture}`
}

// A model with what the game would color by the biome painted in one color.
function painted (files, name, kind) {
  const model = resolve(files.newest, name)
  const keys = gray(model)
  if (!keys.size) return named(files, name)
  files.model(name)
  const path = `${bare(name)}_${kind}`
  files.put(`assets/refract/models/${path}.json`, text({
    parent: `minecraft:${bare(name)}`,
    textures: Object.fromEntries([...keys].map(key => [key, paint(files, model.textures[key], kind)]))
  }))
  return `refract:${path}`
}

// A model cut along the holes in its pictures, in one color if `kind` names one. `locked`: how the model is turned,
// if its pictures aren't to turn with it.
function inPieces (files, name, kind, plain, locked) {
  const model = resolve(files.newest, name)
  if (!model.elements) return named(files, name)
  const keys = kind ? gray(model) : new Set()
  const as = keys.size ? { as: (t, key) => keys.has(key) ? paint(files, t, kind) : `minecraft:${t}`, mark: `_${kind}` } : {}
  return files.pieces(name, t => holed(files.newest, t), { plain, lock: locked && locks(locked), ...as })
}

function nothing (files) {
  files.put('assets/refract/models/block/nothing.json', text({ elements: [] }))
  return 'refract:block/nothing'
}
