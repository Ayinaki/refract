import { at } from '../context.js'

/** Up to 1.15.2 a click goes through fire to the block under it; from 1.16 fire is hit itself. */
export const hitsFire = protocol => protocol >= 735

export default {
  name: 'fire',
  timeoutMs: 30000,
  async run (ctx) {
    const { server, client } = ctx
    const base = at(2, 0, 0)
    const fire = at(2, 1, 0)
    await ctx.put(base, 'netherrack') // on netherrack fire never burns out
    await ctx.put(fire, 'fire')
    if (!await server.hasBlock(fire, 'fire')) throw new Error('the server put the fire out by itself')
    const start = Date.now()
    const own = hitsFire(ctx.protocol)
    if (own) await client.dig(fire, { ms: 0 })
    else await client.punch(base, 1)
    if (!await ctx.until(() => server.hasBlock(fire, 'air'), 1500)) ctx.problem('the fire still burns on the server', ctx.packets(/block_dig|block_change|acknowledge/, start))
    if (!await server.hasBlock(base, 'netherrack')) ctx.problem('the punch broke the block under the fire')
    return { hit: own ? 'the fire block' : 'the top face of the block under the fire' }
  }
}
