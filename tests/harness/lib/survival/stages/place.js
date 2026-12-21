import { at, spot } from '../context.js'

export default {
  name: 'place',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const rows = []
    const blocks = ['birch_planks', 'birch_log', 'red_wool', 'dirt', 'granite', 'torch']
    const places = [at(2, 0, 0), at(0, 0, 2), at(-2, 0, 0), at(0, 0, -2), at(2, 0, 2), at(-2, 0, 2)]
    for (const [i, block] of blocks.entries()) {
      const pos = places[i]
      ctx.touch(pos, block)
      await ctx.give(36 + i, block, 5)
      await client.select(i)
      await client.place({ ...pos, y: pos.y - 1 }, 1)
      if (!await ctx.until(() => server.hasBlock(pos, block), 1000)) ctx.problem(`${block} at ${spot(pos)}: the server never placed it`)
      await ctx.idle(1000)
      const left = await server.count(block)
      if (left !== 4) ctx.problem(`${block}: the server's stack holds ${left} afterwards, not 4`)
      rows.push({ block, shown: client.block(pos)?.name, left })
    }
    return { rows }
  }
}
