import { at } from '../context.js'

export default {
  name: 'use',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    // Eating: hungry first, then bread for as long as the client chews.
    await server.order(`effect give ${ctx.username} minecraft:hunger 4 255 true`)
    const hungry = await ctx.until(async () => { const f = await server.data('foodLevel'); return f <= 14 ? { f } : null }, 8000)
    await server.ask(`effect clear ${ctx.username} minecraft:hunger`)
    if (!hungry) throw new Error('the hunger effect did not make the player hungry')
    const before = await server.data('foodLevel')
    await ctx.give(36, 'bread', 3)
    await client.select(0)
    await client.eat()
    await ctx.idle(500)
    const after = await server.data('foodLevel')
    if (after !== before + 5) ctx.problem(`eating bread took food from ${before} to ${after}, not ${before + 5}`)
    if (await server.count('bread') !== 2) ctx.problem(`the server has ${await server.count('bread')} bread after one was eaten, not 2`)
    if (!await ctx.until(() => client.food() === after, 1000)) ctx.problem(`the client shows ${client.food()} food, the server has ${after}`)

    // Durability: one block costs one point, on both sides (checked by the comparison).
    await ctx.give(37, 'iron_axe')
    await client.select(1)
    const pos = at(2, 0, 0)
    await ctx.put(pos, 'birch_log')
    await client.dig(pos, { ms: client.digMs(pos) })
    await ctx.idle(500)
    const damage = (await server.inventory())[37]?.components['minecraft:damage'] ?? 0
    if (damage !== 1) ctx.problem(`the server's axe has ${damage} damage after one block, not 1`)
    return { food: [before, after], damage }
  }
}
