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

const javaHash = text => [...text].reduce((hash, c) => (Math.imul(hash, 31) + c.charCodeAt(0)) | 0, 0)

/**
 * Recipes in the order a Java `HashMap` keyed by their names gives them back: by the slot of the hash,
 * in a table that doubles when it is three quarters full.
 */
export function mapOrder (recipes) {
  let size = 16
  while (recipes.length > size * 0.75) size *= 2
  const slot = ({ recipeId }) => {
    const [path, namespace = 'minecraft'] = recipeId.split(':').reverse()
    const hash = (Math.imul(javaHash(namespace), 31) + javaHash(path)) | 0
    return (hash ^ (hash >>> 16)) & (size - 1)
  }
  return recipes.map(r => [slot(r), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r)
}

/**
 * The rows a stonecutter lists for a wire stack: the name and count of each result, in the client's
 * order. `packet` is the `declare_recipes` it got last. Up to 1.21.1 the client sorts the recipes by
 * the result's translation key (`RecipeManager.getRecipesFor`, read in the jars from 1.14.4 on), and up to
 * 1.20.4 those with the same key come in the order of a `HashMap`. Later it keeps the order they came in.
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
  const cuts = packet.recipes.filter(r => /^(?:minecraft:)?stonecutting$/.test(r.type))
  return (protocol <= 765 ? mapOrder(cuts) : cuts)
    .filter(r => r.data.ingredient.some(i => !isEmpty(i) && idOf(i) === idOf(stack)))
    .map(r => ({ ...row(r.data.result), key: descriptionKey(protocol, items.get(idOf(r.data.result))) }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    .map(({ name, count }) => ({ name, count }))
}
