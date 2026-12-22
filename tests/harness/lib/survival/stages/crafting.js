import { at } from '../context.js'
import { act, closeChecked, describe, holdings, openBlock } from '../containers.js'
import { clientStack, stackProblems } from '../items.js'

// `grid` has the cells of a 3x3 or 2x2 grid by number, from 1. `result` is what the server makes.
const TABLE = [
  { what: 'sticks', items: ['oak_planks'], grid: { 2: 0, 5: 0 }, result: ['stick', 4] },
  { what: 'a furnace', items: ['cobblestone'], grid: { 1: 0, 2: 0, 3: 0, 4: 0, 6: 0, 7: 0, 8: 0, 9: 0 }, result: ['furnace', 1] },
  { what: 'a dye', items: ['poppy'], grid: { 5: 0 }, result: ['red_dye', 1] },
  // Results and ingredients newer than the oldest clients, which work the result out themselves.
  { what: 'a barrel', items: ['oak_planks', 'oak_slab'], grid: { 1: 0, 3: 0, 4: 0, 6: 0, 7: 0, 9: 0, 2: 1, 8: 1 }, result: ['barrel', 1] },
  { what: 'planks of a newer wood', items: ['pale_oak_log'], grid: { 5: 0 }, result: ['pale_oak_planks', 4] },
  { what: 'a stick of bamboo', items: ['bamboo'], grid: { 2: 0, 5: 0 }, result: ['stick', 1] },
  { what: 'copper', items: ['copper_ingot'], grid: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 }, result: ['copper_block', 1] },
  // A recipe of 1.8 that is gone.
  { what: 'an enchanted golden apple', items: ['gold_block', 'apple'], grid: { 1: 0, 2: 0, 3: 0, 4: 0, 6: 0, 7: 0, 8: 0, 9: 0, 5: 1 }, result: null }
]
const HAND = [
  { what: 'planks', items: ['spruce_log'], grid: { 1: 0 }, result: ['spruce_planks', 4] },
  { what: 'a crafting table', items: ['oak_planks'], grid: { 1: 0, 2: 0, 3: 0, 4: 0 }, result: ['crafting_table', 1] },
  { what: 'planks of a newer wood', items: ['mangrove_log'], grid: { 2: 0 }, result: ['mangrove_planks', 4] }
]

async function craft (ctx, screen, { what, items, grid, result }) {
  const { client, server } = ctx
  const step = (does, fn, options) => act(ctx, `${what}, ${does}`, screen, [], fn, { exact: false, ...options })
  const click = (slot, button, mode) => client.clickAs(slot, button, mode, screen)
  await server.order(`clear ${ctx.username}`)
  await ctx.idle(200)
  const need = items.map((_name, i) => Object.values(grid).filter(n => n === i).length)
  for (const [i, item] of items.entries()) await ctx.give(36 + i, item, need[i] * 2)

  for (const i of items.keys()) {
    await step('fill the grid', () => {
      click(screen.at(36 + i), 0, 0)
      for (const [cell, n] of Object.entries(grid)) if (n === i) click(Number(cell), 1, 0)
      click(screen.at(36 + i), 0, 0)
    })
  }
  const made = result && { name: result[0], count: result[1], components: {} }
  const shows = () => stackProblems(ctx.protocol, made, screen.read(0))
  await ctx.until(() => !shows().length, 1000)
  for (const p of shows()) ctx.problem(`${what}, in the grid: ${p}`)
  if (!result) {
    // Nothing to take: a click on the result must leave nothing behind.
    await step('click the result', () => click(0, 0, 0))
    if (client.cursor()) ctx.problem(`${what}, click the result: the cursor holds ${describe(clientStack(ctx.protocol, client.cursor()))}`)
  } else {
    await step('take the result', () => { click(0, 0, 0); click(screen.at(20), 0, 0) })
    const slot = (await server.inventory())[20]
    if (slot?.name !== made.name || slot.count !== made.count) ctx.problem(`${what}: the server has ${describe(slot)} after taking the result, not ${describe(made)}`)
    // The other half, with a shift click on the result.
    for (const i of items.keys()) {
      await step('fill it again', () => {
        click(screen.at(36 + i), 0, 0)
        for (const [cell, n] of Object.entries(grid)) if (n === i) click(Number(cell), 1, 0)
        click(screen.at(36 + i), 0, 0)
      })
    }
    await step('shift click the result', () => click(0, 0, 1))
    const count = await server.count(made.name)
    if (count !== made.count * 2) ctx.problem(`${what}: the server has ${count} ${made.name} after a shift click, not ${made.count * 2}`)
  }
}

export default {
  name: 'crafting',
  timeoutMs: 240000,
  async run (ctx) {
    const { client, server } = ctx
    for (const recipe of HAND) await craft(ctx, client.mine, { ...recipe, what: `by hand, ${recipe.what}` })
    const pos = at(0, 0, 2)
    let screen = await openBlock(ctx, pos, 'crafting_table', 'crafting')
    if (!screen) return
    for (const recipe of TABLE) {
      if (client.screen !== screen) {
        screen = await openBlock(ctx, pos, 'crafting_table', 'crafting')
        if (!screen) return
      }
      await craft(ctx, screen, recipe)
      // What is left in the grid comes back as the window closes.
      const before = recipe.result ? null : await holdings(ctx)
      if (before) {
        for (const [i, item] of recipe.items.entries()) before[item] = Object.values(recipe.grid).filter(n => n === i).length * 2
        await closeChecked(ctx, `${recipe.what}, close with a full grid`, Object.fromEntries(Object.entries(before).sort()))
        await ctx.compare(200)
      }
    }

    // Shift clicking the result makes all there is.
    await server.order(`clear ${ctx.username}`)
    screen = await openBlock(ctx, pos, 'crafting_table', 'crafting')
    if (!screen) return
    await ctx.give(36, 'oak_log', 40)
    const click = (slot, button, mode) => client.clickAs(slot, button, mode, screen)
    await act(ctx, 'planks from 40 logs, fill', screen, [], () => { click(screen.at(36), 0, 0); click(5, 0, 0) }, { exact: false })
    await act(ctx, 'planks from 40 logs, shift click', screen, [], () => click(0, 0, 1), { exact: false })
    if (await server.count('oak_planks') !== 160) ctx.problem(`planks from 40 logs: the server has ${await server.count('oak_planks')}, not 160`)
    client.closeWindow()
  }
}
