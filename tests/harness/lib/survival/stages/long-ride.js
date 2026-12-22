import { at } from '../context.js'
import { entityData } from '../entities.js'
import { Mounts, STICKS } from '../mount.js'

// A server may kick who does nothing for some minutes. Riding is doing something, also where the client
// sends the one key it holds and the server moves the mount. Takes over a minute, so only runs when asked for.
const SECONDS = 70

export default {
  name: 'long-ride',
  onRequest: true,
  timeoutMs: (SECONDS + 30) * 1000,
  async run (ctx) {
    const { server, client } = ctx
    const mounts = new Mounts(ctx)
    const p = at(0, 0, 2)
    // The server moves a horse for 1.8 only, and a strider for those that see it as a mob nobody steers.
    const what = ctx.protocol < 107 ? 'horse' : 'strider'
    const selector = '@e[tag=long_ride,limit=1]'
    const where = async () => (await entityData(server, selector, 'Pos'))[2]
    try {
      await server.order('setidletimeout 1')
      await server.order(`clear ${ctx.username}`)
      if (STICKS[what]) await ctx.give(36, STICKS[what].stick)
      await client.select(0)
      // Slow, so it's still on the ground of the test after a minute.
      const own = what === 'horse' ? 'Tame:1b,' : ''
      await server.order(`summon minecraft:${what} ${p.x}.5 -60 ${p.z}.5 {Silent:1b,Tags:["long_ride"],${own}equipment:{saddle:{id:"minecraft:saddle",count:1}},attributes:[{id:"minecraft:movement_speed",base:0.02}]}`)
      const id = await ctx.until(() => client.entityAt({ x: p.x + 0.5, y: -60, z: p.z + 0.5 }, 2), 3000)
      if (!id) { ctx.problem(`the ${what} never reached the client`); return }
      await ctx.idle(300)
      await client.useEntity(id)
      if (!await ctx.until(() => mounts.riding === id, 2000)) { ctx.problem(`a right click doesn't get the player on the ${what}`); return }
      const from = await where()
      const why = mounts.steers(id, STICKS[what]?.stick ?? null)
      await mounts.drive(id, { forward: true }, { ticks: SECONDS * 20, held: STICKS[what]?.stick ?? null })
      const went = Math.round((await where() - from) * 10) / 10
      if (went < SECONDS / 20) ctx.problem(`the ${what} went ${went} blocks in ${SECONDS} seconds`)
      if (mounts.riding !== id) ctx.problem(`the player is no longer on the ${what}`)
      return { went, summary: `rode a ${what} for ${SECONDS} seconds, ${went} blocks, with an idle limit of one minute (${why.yes ? 'its own game' : why.why})` }
    } finally {
      mounts.stop()
      await server.order('setidletimeout 0')
      await server.order(`ride ${ctx.username} dismount`)
      await server.ask(`tp ${selector} 8 -400 8`)
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    }
  }
}
