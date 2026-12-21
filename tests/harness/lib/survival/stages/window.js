import { describe } from '../context.js'

export default {
  name: 'window',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client } = ctx
    // A number key over a slot swaps it with that hotbar slot.
    await ctx.give(20, 'birch_log', 7)
    await ctx.give(38, 'red_wool', 3)
    await client.swap(20, 2)
    await ctx.idle(500)
    let slots = await server.inventory()
    if (slots[20]?.name !== 'red_wool' || slots[38]?.name !== 'birch_log') ctx.problem(`swap: the server has ${describe(slots[20])} in slot 20 and ${describe(slots[38])} in slot 38`)
    await ctx.compare()

    // One log in the 2x2 grid, the planks out of it.
    await client.click(38)
    await client.click(1, 1)
    await client.click(38)
    const result = await ctx.until(() => { const s = ctx.shown(0); return s?.count === 4 ? s : null }, 2000)
    if (!result) ctx.problem(`crafting: the result slot shows ${describe(ctx.shown(0))}, not 4 birch_planks`)
    await client.click(0)
    await client.click(40)
    await ctx.idle(500)
    slots = await server.inventory()
    if (slots[40]?.name !== 'birch_planks' || slots[40].count !== 4) ctx.problem(`crafting: the server has ${describe(slots[40])} in slot 40, not 4 birch_planks`)
    if (slots[38]?.count !== 6) ctx.problem(`crafting: the server has ${describe(slots[38])} left, not 6 birch_log`)
    return { result: describe(result) }
  }
}
