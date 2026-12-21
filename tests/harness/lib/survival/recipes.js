// What a client's stonecutter offers, from the recipes it was sent.
import minecraftData from 'minecraft-data'
import { clientLibrary } from '../versions.js'
import { isEmpty, itemRegistry } from './items.js'

const idOf = raw => raw.itemId ?? raw.blockId ?? raw.id

/** The key a client up to 1.21.1 sorts by, `Item.getDescriptionId`. */
function descriptionKey (protocol, name) {
  const { blocksByName } = minecraftData(clientLibrary(protocol).version)
  return `${blocksByName[name] ? 'block' : 'item'}.minecraft.${name}`
}

/**
 * The rows a stonecutter lists for a wire stack: the name and count of each result, in the client's
 * order. `packet` is the `declare_recipes` it got last. Up to 1.21.1 the client sorts the recipes by
 * the result's translation key (`RecipeManager.getRecipesFor`, read in the jars from 1.14.4 on), later
 * it keeps the order they came in.
 */
export function stonecutterRows (protocol, packet, stack) {
  if (!packet || isEmpty(stack)) return []
  const { items } = itemRegistry(protocol)
  const row = raw => ({ name: items.get(idOf(raw)) ?? `item ${idOf(raw)}`, count: raw.itemCount ?? raw.count ?? 1 })
  if (protocol >= 768) {
    return packet.stoneCutterRecipes
      .filter(r => (r.input.ids ?? []).includes(idOf(stack)))
      .map(r => row(typeof r.slotDisplay.data === 'number' ? { id: r.slotDisplay.data } : r.slotDisplay.data))
  }
  return packet.recipes
    .filter(r => /^(?:minecraft:)?stonecutting$/.test(r.type) && r.data.ingredient.some(i => !isEmpty(i) && idOf(i) === idOf(stack)))
    .map(r => ({ ...row(r.data.result), key: descriptionKey(protocol, items.get(idOf(r.data.result))) }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    .map(({ name, count }) => ({ name, count }))
}
