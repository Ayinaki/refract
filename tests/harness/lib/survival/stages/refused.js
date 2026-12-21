// A dig the server does not allow, outside the world border. The block has to come back on the
// client, which took it away by itself.
import { HOME, at } from '../context.js'

// Not where another stage digs: the server accepts a finish at the last place it allowed a start.
const CASES = [['dirt', at(2, 0, 1)], ['dandelion', at(2, 0, -1)]]

export default {
  name: 'refused',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client } = ctx
    const rows = []
    try {
      for (const [block, pos] of CASES) await ctx.put(pos, block)
      // The border runs between the player and the blocks.
      await server.order(`worldborder center ${HOME.x - 9} ${HOME.z}`)
      await server.order('worldborder set 20')
      await ctx.idle(400 + (ctx.options.latency ?? 0))
      await client.select(8)
      for (const [block, pos] of CASES) {
        const start = Date.now()
        const before = client.block(pos)?.name
        await client.dig(pos, { ms: client.digMs(pos) })
        await ctx.idle(1000 + (ctx.options.latency ?? 0))
        const shown = client.block(pos)?.name
        rows.push({ block, before, shown })
        if (!await server.hasBlock(pos, block)) ctx.problem(`${block}: the server let the dig through`)
        else if (shown !== before) {
          ctx.problem(`${block}: the server refused the dig, but the client shows ${shown}`, ctx.packets(/block_dig|block_change|acknowledge/, start))
        }
      }
      await ctx.compare()
    } finally {
      await server.order('worldborder center 0 0')
      await server.order('worldborder set 59999968')
    }
    return { rows }
  }
}
