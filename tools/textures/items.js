// How each item an older game lacks gets its own look there.
//
// Up to 1.21.1 the stand-in item gets a number, its `custom_model_data`, on which the stand-in's own
// model picks another. From 1.21.2 a stack names its model itself (`item_model`), and from 1.21.4 the
// name is that of an item definition, which the pack can take from the newest client as it is.
import { bare, edit, resolve, text } from './files.js'
import { shape } from './shapes.js'

/** The first protocol whose stacks name their model, and the first with item definitions. */
export const NAMED = 768
export const DEFINED = 769

/** An item's `custom_model_data` is this plus its ID. */
export const NUMBERS = 14000000

// Items the game colors by itself, whatever model they have, up to 1.21.3 (`ItemColors`). A picture
// that has its colors already would get them twice, so those go on another item.
const COLORED = /^(vine|lily_pad|(short_|tall_)?grass|(large_)?fern|(oak|spruce|birch|jungle|acacia|dark_oak|mangrove)_leaves|leather_\w+)$/

// The item of 26.4 to send in place of the stand-in `base`, if that one's colors would be wrong.
function uncolored (base, definition, flat) {
  // Eggs come in two colors the game picks. The ghast's are nearly white.
  if (base.endsWith('_spawn_egg')) return 'ghast_spawn_egg'
  if (definition.model.tints?.[0].type === 'minecraft:grass') return 'short_grass'
  // The game colors every potion. Milk is drunk too, one to a slot.
  if (base === 'potion') return 'milk_bucket'
  return flat && COLORED.test(base) ? 'paper' : null
}

/** The one model of an item definition that shows best what the item is. */
export function mainModel (model) {
  switch (bare(model.type)) {
    case 'model': return model
    case 'condition': return mainModel(model.on_false)
    case 'select': return mainModel(shown(model))
    case 'range_dispatch': return mainModel(model.fallback ?? model.entries[0].model)
    default: throw new Error(`no single model shows an item that is ${model.type}`)
  }
}

// What an item looks like in the inventory where that depends on where it is seen.
function shown (select) {
  const inventory = select.cases.find(c => [c.when].flat().includes('gui'))
  return inventory && bare(inventory.model.type) === 'model' ? inventory.model : select.fallback
}

/**
 * Gives the items `missing` ([{ name, id, base }]) their look, puts what that takes in `files`, and
 * returns what the engine must know: [{ id, name, as }], the items with a look, and the item of 26.4 one
 * goes as where that isn't its usual stand-in. `named` gives the client's name for an item of 26.4.
 */
export function dressItems (files, missing, named) {
  const { newest, client, protocol } = files
  const out = []
  const numbers = new Map()
  for (const { name, id, base } of missing) {
    const definition = newest.json(`items/${name}.json`)
    if (protocol >= DEFINED) {
      define(files, name, definition)
      out.push({ id, name })
      continue
    }
    const model = shape(files, name, definition.model) ?? mainModel(definition.model).model
    files.model(model)
    const flat = !model.startsWith('refract:') && !resolve(newest, model).elements
    const other = uncolored(base, definition, flat)
    const shownAs = other ? named(other) : base
    out.push({ id, name, ...(other && { as: other }) })
    if (protocol >= NAMED) {
      const own = `models/item/${name}.json`
      if (bare(model) !== `item/${name}`) files.put(`assets/minecraft/${own}`, text({ parent: model }))
      continue
    }
    if (!numbers.has(shownAs)) numbers.set(shownAs, [])
    numbers.get(shownAs).push([NUMBERS + id, model])
  }
  for (const [base, list] of numbers) {
    files.files.set(`assets/minecraft/models/item/${base}.json`, withNumbers(files, base, list.sort((a, b) => a[0] - b[0])))
  }
  return out
}

// From 1.21.4: the newest client's own definition, or one of ours for what the game has no code for.
function define (files, name, { model }) {
  const own = known(files, model) ? null : shape(files, name, model)
  if (own) files.put(`assets/minecraft/items/${name}.json`, text({ model: { type: 'minecraft:model', model: own } }))
  else files.definition(name)
}

// Whether the client can draw all of an item definition.
function known ({ protocol }, model) {
  const s = JSON.stringify(model)
  return !(protocol < 773 && s.includes('"minecraft:copper_golem_statue"')) && !(protocol < 775 && s.includes('"transformation"'))
}

/**
 * The model of item `base` as the client has it, with another for each [number, model] of `list`.
 * The first files of the pack that take the place of the client's own: all of theirs must stay.
 */
function withNumbers ({ newest, client }, base, list) {
  const file = `models/item/${base}.json`
  const ours = [...list, [list.at(-1)[0] + 1, `item/${base}`]].map(([n, model]) => ({ predicate: { custom_model_data: n }, model }))
  const own = client.json(file)
  const overrides = [...theirs(base, own.overrides ?? []), ...ours]
  // The newest client mostly still has the file, but for the overrides.
  if (newest.has(file) && JSON.stringify(settled(newest.json(file))) === JSON.stringify(settled(own))) {
    const s = newest.read(file).toString('utf8')
    return edit(file, [[s.lastIndexOf('}'), 0, `,"overrides":${JSON.stringify(overrides)}`]])
  }
  const { parent, textures, overrides: _, ...more } = own
  if (base === 'chest') {
    const kept = 'models/item/template_chest.json'
    const s = newest.read(kept).toString('utf8')
    if (JSON.stringify(newest.json(kept).display) !== JSON.stringify(own.display)) throw new Error('chests are held another way now')
    const head = { parent, textures, overrides }
    return edit(kept, [[s.indexOf('{'), 1, `${JSON.stringify(head).slice(0, -1)},`]])
  }
  if (Object.keys(more).length) throw new Error(`${client.version}: the model of ${base} has ${Object.keys(more)} the newest has no file for`)
  return text({ parent, textures, overrides })
}

const settled = ({ overrides, parent, textures = {}, ...more }) => ({ parent: parent && bare(parent), textures: Object.fromEntries(Object.entries(textures).map(([k, v]) => [k, bare(v.sprite ?? v)])), ...more })

// The overrides the client's own model has, written out by their rule, and checked to be just those.
function theirs (base, wanted) {
  if (!wanted.length) return []
  let made
  if (base === 'compass') {
    const at = i => i === 0 ? 0 : (2 * i - 1) / 64
    const frame = i => `item/compass${(16 + i) % 32 === 16 ? '' : `_${String((16 + i) % 32).padStart(2, '0')}`}`
    made = Array.from({ length: 33 }, (_, i) => ({ predicate: { angle: at(i) }, model: frame(i) }))
  } else if (base === 'bundle') {
    made = [{ predicate: { filled: 1e-7 }, model: 'item/bundle_filled' }]
  } else {
    const own = base.split('_')[0]
    made = ['quartz', 'iron', 'netherite', 'redstone', 'copper', 'gold', 'emerald', 'diamond', 'lapis', 'amethyst']
      .map((m, i) => ({ predicate: { trim_type: (i + 1) / 10 }, model: `item/${base}_${m}${m === own ? '_darker' : ''}_trim` }))
  }
  const plainly = l => JSON.stringify(l.map(o => [bare(o.model), o.predicate]))
  if (plainly(made) !== plainly(wanted)) throw new Error(`the overrides of ${base} are others than its rule gives:\n${plainly(wanted)}\n${plainly(made)}`)
  return made
}
