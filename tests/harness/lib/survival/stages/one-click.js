// Small blocks an older game breaks at one click, and the server doesn't: what becomes of them afterwards.
import { at } from '../context.js'

const HERE = at(2, 0, 0)
const CASES = [
  ['lantern', null], ['lantern', 'iron_pickaxe'], ['amethyst_cluster', null], ['lightning_rod', null], ['candle', null],
  ['bamboo', null], ['oak_wall_hanging_sign[facing=north]', null]
]

export default {
  name: 'one-click',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const rows = []
    for (const [block, tool] of CASES) {
      if (tool) await ctx.give(36, tool)
      await client.select(tool ? 0 : 8)
      await ctx.put(HERE, block)
      await ctx.idle(300)
      const ms = client.digMs(HERE)
      const start = Date.now()
      await client.dig(HERE, { ms })
      const seen = []
      let shown = false
      let gone = null
      for (let asked = start; Date.now() - start < 7000 && !(gone && Date.now() - start > gone + 500);) {
        const now = !client.block(HERE)?.air
        if (now !== shown) seen.push(`${now ? 'back' : 'gone'} ${Date.now() - start}`)
        shown = now
        if (!gone && Date.now() - asked > 300) { asked = Date.now(); if (await server.hasBlock(HERE, 'air')) gone = Date.now() - start }
        await ctx.idle(25)
      }
      rows.push(`${block} by ${tool ?? 'hand'} (${ms} ms): ${seen.join(', ') || 'never back'}; server ${gone}`)
      await server.setBlock(HERE, 'air')
      await server.ask('kill @e[type=minecraft:item]')
      await ctx.idle(300)
    }
    return { rows }
  }
}
