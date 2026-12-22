// The recipe book as a client keeps it: what the server told it, and what it would show.
import { isEmpty, itemRegistry } from './items.js'

/** The first version with a recipe book, and the first that is told what its recipes are. */
export const BOOK_FROM = 335
const DECLARED_FROM = 393
/** From here a recipe is a number with what the book shows of it, not a name. */
const NUMBERED_FROM = 768

// 1.12 has its recipes built in, by number: 11 special ones, then the files of `assets/minecraft/recipes` in
// the 1.12, 1.12.1 and 1.12.2 jars from last to first. These are the ones the stages click.
const BUILT_IN = new Map([[42, 'torch'], [60, 'stick'], [63, 'spruce_planks'], [163, 'oak_planks'], [310, 'furnace'], [360, 'crafting_table'], [376, 'chest']])

const idOf = raw => raw.itemId ?? raw.blockId ?? raw.id
const countOf = raw => raw.itemCount ?? raw.count ?? 1
const bare = name => name.replace(/^minecraft:/, '')

export class RecipeBook {
  constructor (protocol) {
    this.protocol = protocol
    /** What the client has been told of each recipe, by name or number. */
    this.recipes = new Map()
    this.unlocked = new Set()
    /** Recipes a note was shown for, and those marked as new. */
    this.noted = []
    this.marked = new Set()
    /** Recipes the server showed as wanting ingredients. */
    this.ghosts = []
    this.settings = null
    this.faults = []
    /** When the book last changed, and how many times it was told all recipes. */
    this.changed = 0
    this.declared = 0
  }

  observe (name, p) {
    const told = this[name]
    if (!told || !/^(?:declare_recipes|unlock_recipes|recipe_book_(?:add|remove|settings)|craft_recipe_response)$/.test(name)) return
    this.changed = Date.now()
    told.call(this, p)
  }

  declare_recipes (p) {
    if (this.protocol >= NUMBERED_FROM) return
    this.declared++
    this.recipes = new Map()
    for (const { recipeId, name = recipeId, type, data } of p.recipes) {
      if (this.recipes.has(name)) this.faults.push(`the recipe ${name} is declared twice`)
      this.recipes.set(name, { type: bare(type), ...data })
    }
  }

  unlock_recipes (p) {
    const { action, recipes1, recipes2, ...settings } = p
    this.settings = settings
    if (action === 2) {
      for (const id of recipes1) this.unlocked.delete(id)
      return
    }
    for (const id of recipes1) {
      // The client passes over a name it was not told of.
      if (this.protocol >= DECLARED_FROM && !this.recipes.has(id)) { this.faults.push(`the recipe ${id} is unlocked, but was never declared`); continue }
      this.unlocked.add(id)
      if (action === 1) { this.noted.push(id); this.marked.add(id) }
    }
    for (const id of recipes2 ?? []) this.marked.add(id)
  }

  recipe_book_add ({ entries, replace }) {
    if (replace) { this.recipes.clear(); this.unlocked.clear(); this.marked.clear() }
    for (const { recipe, flags } of entries) {
      this.recipes.set(recipe.displayId, { type: recipe.display.type, ...recipe.display.data })
      this.unlocked.add(recipe.displayId)
      if (flags.notification) this.noted.push(recipe.displayId)
      if (flags.highlight) this.marked.add(recipe.displayId)
    }
  }

  recipe_book_remove ({ recipeIds }) { for (const id of recipeIds) { this.recipes.delete(id); this.unlocked.delete(id) } }
  recipe_book_settings (p) { this.settings = p }
  craft_recipe_response (p) { this.ghosts.push({ windowId: p.windowId, recipe: p.recipe ?? p.recipeDisplay }) }

  /** The recipes the player sees: unlocked ones the client has been told of. */
  get known () { return [...this.unlocked].filter(id => this.protocol < DECLARED_FROM || this.recipes.has(id)) }

  /** The name and count of what a recipe makes, in the client's own items. The count is null where it is not known. */
  makes (id) {
    if (this.protocol < DECLARED_FROM) return BUILT_IN.has(id) ? { name: BUILT_IN.get(id), count: null } : null
    const { items } = itemRegistry(this.protocol)
    let raw = this.recipes.get(id)?.result
    if (this.protocol >= NUMBERED_FROM) raw = raw?.type === 'item' ? { itemId: raw.data } : raw?.data
    return isEmpty(raw) ? null : { name: items.get(idOf(raw)) ?? `item ${idOf(raw)}`, count: countOf(raw) }
  }

  /**
   * What a recipe takes, a list of item IDs for each ingredient, or null where the client was not told in
   * a way this reads: 1.12's own recipes, and displays that name a tag.
   */
  takes (id) {
    if (this.protocol < DECLARED_FROM || this.protocol >= NUMBERED_FROM) return null
    const { ingredient, ingredients = [ingredient] } = this.recipes.get(id) ?? {}
    const cells = Array.isArray(ingredients[0]?.[0]) ? ingredients.flat() : ingredients
    return cells.map(choices => choices.filter(raw => !isEmpty(raw)).map(idOf)).filter(choices => choices.length)
  }

  /**
   * Whether the book's filter leaves the recipe in for a player with these wire stacks: each ingredient
   * has an item of its own. A named, enchanted or damaged stack does not count (`StackedContents`).
   */
  craftable (id, stacks) {
    const have = new Map()
    for (const raw of stacks) {
      if (isEmpty(raw) || raw.nbtData || raw.components?.length) continue
      have.set(idOf(raw), (have.get(idOf(raw)) ?? 0) + countOf(raw))
    }
    const wants = this.takes(id)
    if (!wants) return null
    const place = n => n === wants.length || wants[n].some(item => {
      if (!have.get(item)) return false
      have.set(item, have.get(item) - 1)
      const fits = place(n + 1)
      have.set(item, have.get(item) + 1)
      return fits
    })
    return wants.length > 0 && place(0)
  }

  /** The packet a click on the recipe sends, with shift for as many as there are ingredients for. */
  click (id, windowId, all = false) {
    return { windowId, [this.protocol >= NUMBERED_FROM ? 'recipeId' : 'recipe']: id, makeAll: all }
  }
}
