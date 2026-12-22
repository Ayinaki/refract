import { at } from '../context.js'
import { act, closeChecked, holdings, openBlock } from '../containers.js'
import { clientStack, describe, isEmpty, isNative } from '../items.js'
import { BOOK_FROM } from '../recipe-book.js'
import { MOVES_ITSELF, recipeMoves } from '../recipe-moves.js'

// `recipe` is the server's name for it, `have` what the player carries, `grid` how many the click puts in
// the grid or the furnace, and `makes` what a shift click on the result then gives. `all` clicks with shift.
const TABLE = [
  { recipe: 'furnace', have: { cobblestone: 10 }, grid: 8, makes: ['furnace', 1] },
  { recipe: 'stick', have: { oak_planks: 9 }, all: true, grid: 8, makes: ['stick', 16] },
  // More than a stack of one kind, and an ingredient that may be many things.
  { recipe: 'chest', have: { spruce_planks: 64, birch_planks: 20 }, all: true, grid: 80, makes: ['chest', 10] },
  { recipe: 'white_bed', have: { white_wool: 3, oak_planks: 2, birch_planks: 2, jungle_planks: 3 }, grid: 6, makes: ['white_bed', 1] },
  { recipe: 'furnace', have: { cobblestone: 5 }, ghost: true },
  // Newer than the oldest clients with a book.
  { recipe: 'pale_oak_planks', have: { pale_oak_log: 3 }, all: true, grid: 3, makes: ['pale_oak_planks', 12] },
  { recipe: 'copper_block', have: { copper_ingot: 18 }, grid: 9, makes: ['copper_block', 1] },
  { recipe: 'barrel', have: { oak_planks: 6, oak_slab: 2 }, grid: 8, makes: ['barrel', 1] }
]
const HAND = [
  // Vanilla shows no note for this one (`show_notification`).
  { recipe: 'crafting_table', have: { oak_planks: 5 }, grid: 4, makes: ['crafting_table', 1], quiet: true },
  { recipe: 'spruce_planks', have: { spruce_log: 5 }, all: true, grid: 5, makes: ['spruce_planks', 20] }
]
const COOKED = [
  { block: 'furnace', from: 393, recipe: 'iron_ingot_from_smelting_raw_iron', have: { raw_iron: 5 }, grid: 1 },
  { block: 'furnace', from: 393, recipe: 'glass', have: { sand: 5 }, all: true, grid: 5 },
  { block: 'blast_furnace', from: 477, recipe: 'gold_ingot_from_blasting_raw_gold', have: { raw_gold: 4 }, all: true, grid: 4 },
  { block: 'smoker', from: 477, recipe: 'cooked_beef_from_smoking', have: { beef: 4 }, grid: 1 }
]

const total = stacks => stacks.reduce((n, raw) => n + (isEmpty(raw) ? 0 : raw.itemCount ?? raw.count ?? 1), 0)

/** Makes `recipe` the only one the player knows. Its ID on the client, or null where it has none. */
async function teach (ctx, recipe) {
  const { server, client: { book }, protocol } = ctx
  await server.order(`recipe take ${ctx.username} *`)
  if (!await ctx.until(() => !book.known.length)) ctx.problem(`${book.known.length} recipes are still in the book after the server took them all`)
  const before = book.changed
  book.noted = []
  await server.order(`recipe give ${ctx.username} minecraft:${recipe}`)
  // 1.12 has only the recipes it was built with.
  const id = await ctx.until(() => book.changed !== before && book.known[0], protocol < 393 ? 1000 : 3000)
  if (book.known.length > 1) ctx.problem(`${recipe}: the client learned ${book.known.length} recipes, not one`)
  return id || id === 0 ? id : null
}

/** The packet a click on a recipe sends. */
function click ({ client, protocol }, screen, id, all = false) {
  const { book } = client
  if (protocol !== MOVES_ITSELF) return client.write('craft_recipe_request', book.click(id, screen.id, all))
  const moves = recipeMoves(id, screen.view(), { wide: screen.id ? 3 : 2, held: client.held(), all })
  // This client shows what is missing without asking.
  if (!moves.prepareEntry.length) book.ghosts.push({ windowId: screen.id, recipe: id })
  if (moves.returnEntry.length || moves.prepareEntry.length) client.write('prepare_crafting_grid', { windowId: screen.id, actionNumber: 0, ...moves })
}

/** Clicks one recipe in the book and checks what came of it. `parts` as for `act`. */
async function pick (ctx, screen, { recipe, have, all, grid, makes, ghost, quiet }, { cells, parts = [] }) {
  const { client, server, protocol } = ctx
  const { book } = client
  const what = `${recipe}${all ? ' with shift' : ''}${ghost ? ' with too little' : ''}${screen.id ? '' : ' by hand'}`
  await server.order(`clear ${ctx.username}`)
  await ctx.idle(200)
  for (const [i, [item, count]] of Object.entries(have).entries()) await ctx.give(36 + i, item, count)
  const id = await teach(ctx, recipe)
  if (id === null) {
    if (protocol >= 393 || Object.keys(have).concat(makes?.[0] ?? []).every(name => isNative(protocol, name))) ctx.problem(`${what}: the book does not have it`)
    return false
  }
  if (book.noted.includes(id) === Boolean(quiet)) ctx.problem(`${what}: the client shows ${quiet ? 'a' : 'no'} note for the new recipe`)
  const shown = book.makes(id)
  const name = makes?.[0] ?? recipe
  if (shown && isNative(protocol, name) && makes && shown.name !== name) ctx.problem(`${what}: the book shows ${shown.name}`)
  const filter = book.craftable(id, client.slots().slice(9, 45))
  const native = Object.keys(have).every(item => isNative(protocol, item))
  if (native && filter !== null && filter !== !ghost) ctx.problem(`${what}: the filter ${filter ? 'shows' : 'hides'} it`)

  const before = await holdings(ctx, parts.map(p => p.pos))
  const inGrid = () => cells.map(n => screen.read(n))
  const ghosts = book.ghosts.length
  await act(ctx, `${what}, click the recipe`, screen, parts, () => click(ctx, screen, id, all), { exact: false })
  if (ghost) {
    if (book.ghosts.length === ghosts) ctx.problem(`${what}: the client never saw what is missing`)
    else if (book.ghosts.at(-1).windowId !== screen.id) ctx.problem(`${what}: what is missing is shown in window ${book.ghosts.at(-1).windowId}, not ${screen.id}`)
    else if (protocol < 768 && book.ghosts.at(-1).recipe !== id) ctx.problem(`${what}: what is missing is shown for ${book.ghosts.at(-1).recipe}, not ${id}`)
    if (total(inGrid())) ctx.problem(`${what}: the grid has ${inGrid().filter(s => !isEmpty(s)).map(s => describe(clientStack(protocol, s))).join(', ')}`)
  } else {
    if (book.ghosts.length !== ghosts) ctx.problem(`${what}: the client was told that something is missing`)
    if (!await ctx.until(() => total(inGrid()) === grid, 1500)) ctx.problem(`${what}: ${total(inGrid())} items in the grid, not ${grid}`)
  }
  if (makes) {
    const made = { name, count: makes[1], components: {} }
    await ctx.until(() => !isEmpty(screen.read(0)), 1000)
    await act(ctx, `${what}, take the result`, screen, parts, () => client.clickAs(0, 0, 1, screen), { exact: false })
    if (await server.count(name) !== made.count) ctx.problem(`${what}: the server has ${await server.count(name)} ${name} after a shift click, not ${made.count}`)
  }
  return { before, id }
}

async function settings (ctx) {
  const { client, server, protocol } = ctx
  const set = (open, filter) => protocol >= 751
    ? client.write('recipe_book', { bookId: 0, bookOpen: open, filterActive: filter })
    : client.write('crafting_book_data', {
      type: 1, craftingBookOpen: open, craftingFilter: filter, smeltingBookOpen: false, smeltingFilter: false,
      blastingBookOpen: false, blastingFilter: false, smokingBookOpen: false, smokingFilter: false
    })
  for (const [open, filter] of [[true, true], [false, false]]) {
    set(open, filter)
    const kept = await ctx.until(async () => {
      const book = await server.data('recipeBook')
      return Boolean(book?.isGuiOpen) === open && Boolean(book?.isFilteringCraftable) === filter
    }, 1500)
    if (!kept) ctx.problem(`the server did not keep that the book is ${open ? 'open' : 'closed'} and the filter ${filter ? 'on' : 'off'}`)
  }
}

export default {
  name: 'recipe-book',
  timeoutMs: 240000,
  async run (ctx) {
    const { client, server, protocol } = ctx
    if (protocol < BOOK_FROM) return 'skipped'
    const { book } = client
    const detail = {}

    // Learned by holding an ingredient, as players learn them. That happens once, so whatever an earlier stage gave is forgotten.
    await server.ask(`advancement revoke ${ctx.username} everything`)
    await server.order(`recipe take ${ctx.username} *`)
    await ctx.idle(300)
    book.noted = []
    await ctx.give(36, 'cobblestone', 8)
    if (!await ctx.until(() => book.known.some(id => book.makes(id)?.name === 'furnace'))) ctx.problem('the furnace is not in the book of a player who holds cobblestone')
    detail.learned = book.noted.length

    await settings(ctx)
    for (const recipe of HAND) await pick(ctx, client.mine, recipe, { cells: [1, 2, 3, 4] })
    const pos = at(0, 0, 2)
    const cells = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    for (const recipe of TABLE) {
      const screen = await openBlock(ctx, pos, 'crafting_table', 'crafting')
      if (!screen) return detail
      if (!await pick(ctx, screen, recipe, { cells })) { client.closeWindow(); continue }
      const left = await holdings(ctx)
      await closeChecked(ctx, `${recipe.recipe}, close the table`, left)
    }

    // The same recipe three times puts three in each slot.
    const table = await openBlock(ctx, pos, 'crafting_table', 'crafting')
    if (table) {
      const once = await pick(ctx, table, { recipe: 'furnace', have: { cobblestone: 30 }, grid: 8 }, { cells })
      for (const grid of [16, 24]) {
        if (!once) break
        await act(ctx, `a furnace again, ${grid} in the grid`, table, [], () => click(ctx, table, once.id), { exact: false })
        const inGrid = () => cells.map(n => table.read(n))
        if (!await ctx.until(() => total(inGrid()) === grid)) ctx.problem(`a furnace again: ${total(inGrid())} items in the grid, not ${grid}`)
      }
      if (once) await closeChecked(ctx, 'a furnace three times, close the table', once.before)
    }

    // A second recipe over the first: what was in the grid goes back.
    const screen = await openBlock(ctx, pos, 'crafting_table', 'crafting')
    if (screen) {
      const first = await pick(ctx, screen, { recipe: 'furnace', have: { cobblestone: 8, oak_planks: 2 }, grid: 8 }, { cells })
      const second = first && await teach(ctx, 'stick')
      if (second !== null && first) {
        await act(ctx, 'a stick over a furnace', screen, [], () => click(ctx, screen, second), { exact: false })
        const held = cells.map(n => screen.read(n))
        if (!await ctx.until(() => total(cells.map(n => screen.read(n))) === 2)) ctx.problem(`a stick over a furnace: ${total(held)} items in the grid, not 2`)
        if (await server.count('cobblestone') !== 8) ctx.problem(`a stick over a furnace: the player has ${await server.count('cobblestone')} cobblestone back, not 8`)
        await closeChecked(ctx, 'a stick over a furnace, close the table', first.before)
      }
    }

    for (const { block, from, ...recipe } of COOKED) {
      if (protocol < from) continue
      await server.setBlock(pos, 'air')
      const furnace = await openBlock(ctx, pos, block, block)
      if (!furnace) continue
      const parts = [{ pos, slots: 3 }]
      const done = await pick(ctx, furnace, recipe, { cells: [0], parts })
      if (done) await closeChecked(ctx, `${recipe.recipe}, close the ${block}`, done.before, [pos])
    }
    client.closeWindow()
    await server.setBlock(pos, 'air')

    // The whole book.
    await server.order(`recipe take ${ctx.username} *`)
    await ctx.until(() => !book.known.length)
    const { declared } = book
    const from = Date.now()
    const answer = await server.order(`recipe give ${ctx.username} *`)
    detail.server = Number(/(\d+) recipes?/.exec(answer.join('\n'))?.[1] ?? 0)
    // Quiet for a second is all of it.
    await ctx.until(() => book.known.length && Date.now() - book.changed > 1000, 15000)
    Object.assign(detail, { known: book.known.length, ms: book.changed - from, declared: book.declared - declared })
    const least = protocol < 393 ? 400 : 1200
    if (detail.known < least) ctx.problem(`the client knows ${detail.known} of the server's ${detail.server} recipes`)
    if (protocol < 768) for (const f of new Set(book.faults.splice(0))) ctx.problem(f)
    // The filter over the whole book, for a player with cobblestone only.
    if (protocol >= 393 && protocol < 768) {
      await server.order(`clear ${ctx.username}`)
      await ctx.give(36, 'cobblestone', 8)
      const names = book.known.filter(id => book.craftable(id, client.slots().slice(9, 45))).map(id => book.makes(id)?.name)
      detail.craftable = names
      for (const name of ['furnace', 'cobblestone_stairs', 'lever']) if (names.includes(name) !== (name !== 'lever')) ctx.problem(`with cobblestone alone, the filter ${names.includes(name) ? 'shows' : 'hides'} the ${name}`)
    }
    return detail
  }
}
