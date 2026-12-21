// The player's own state as the bars show it: health, food, experience, air, armor and what the
// attributes come to. The client must have what the server has, before and after each changes.
import { at, spot } from '../context.js'
import { Mirror, agree, attribute } from '../player.js'

export default {
  name: 'vitals',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, username: me, protocol } = ctx
    const mine = new Mirror(client)
    const rows = []
    const same = async (when, values, ms) => { rows.push(await agree(ctx, when, values, ms)) }
    const both = async name => [await attribute(server, name), mine.attribute(name)]
    const health = async () => ({ health: [await server.data('Health'), mine.health] })
    const food = async () => ({ food: [await server.data('foodLevel'), mine.food], saturation: [await server.data('foodSaturationLevel'), mine.saturation] })
    const xp = async () => ({ level: [await server.data('XpLevel'), mine.level], bar: [await server.data('XpP'), mine.bar], points: [await server.data('XpTotal'), mine.points] })

    try {
      await server.order(`damage ${me} 5 minecraft:generic`)
      await same('hurt', async () => ({ ...await health(), ...await food() }))
      await server.order(`attribute ${me} minecraft:max_health base set 40`)
      await server.order(`effect give ${me} minecraft:instant_health 1 3`)
      await same('with 20 hearts', async () => ({ ...await health(), 'max health': await both('max_health') }))
      await server.order(`attribute ${me} minecraft:max_health base set 20`)
      await same('with 10 hearts again', async () => ({ ...await health(), 'max health': await both('max_health') }))
      await server.order(`effect give ${me} minecraft:absorption 60 1`)
      await same('with extra hearts', async () => ({ 'extra hearts': [await server.data('AbsorptionAmount'), mine.extraHearts()] }))
      await server.ask(`effect clear ${me}`)
      await same('without them', async () => ({ 'extra hearts': [await server.data('AbsorptionAmount') ?? 0, mine.extraHearts()] }))

      await server.order(`effect give ${me} minecraft:hunger 2 200`)
      await ctx.idle(2200)
      await same('hungry', food)
      await server.order(`effect give ${me} minecraft:saturation 1 4`)
      await same('fed', food)

      await server.order(`xp add ${me} 100 points`)
      await same('100 points', xp)
      await server.order(`xp add ${me} 27 levels`)
      await same('27 levels more', xp)
      await server.order(`xp set ${me} 0 levels`)
      await server.order(`xp set ${me} 0 points`)
      await same('no experience', async () => { const { level, bar } = await xp(); return { level, bar } })

      const speed = async () => ({ speed: await both('movement_speed') })
      await server.order(`effect give ${me} minecraft:speed 30 2`)
      await same('fast', speed)
      await server.ask(`effect clear ${me}`)
      await server.order(`effect give ${me} minecraft:slowness 30 2`)
      await same('slow', speed)
      await server.ask(`effect clear ${me}`)
      await same('as before', speed)

      if (protocol >= 107) {
        const armor = async () => ({ armor: await both('armor'), toughness: await both('armor_toughness') })
        await server.order(`item replace entity ${me} armor.chest with minecraft:diamond_chestplate`)
        await server.order(`item replace entity ${me} armor.legs with minecraft:iron_leggings`)
        await same('in armor', armor)
        await server.order(`item replace entity ${me} armor.chest with minecraft:air`)
        await server.order(`item replace entity ${me} armor.legs with minecraft:air`)
        await same('out of it', armor)
      }

      // Head under water: two blocks of it, walled in.
      const here = at(0, 0, 0)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1]) await server.setBlock(at(dx, dy, dz), 'glass')
      for (const dy of [0, 1]) { await server.setBlock({ ...here, y: here.y + dy }, 'water'); ctx.touch({ ...here, y: here.y + dy }, 'water') }
      await server.setBlock({ ...here, y: here.y + 2 }, 'glass')
      await ctx.idle(1500)
      let low = 300
      let apart = 0
      for (let n = 0; n < 5; n++) {
        const air = await server.data('Air')
        low = Math.min(low, air)
        apart = Math.max(apart, Math.abs(air - mine.air()))
        await ctx.idle(100)
      }
      rows.push({ when: 'under water', air: low, apart })
      if (low >= 300) ctx.problem(`under water at ${spot(here)}: the server takes no air`)
      else if (apart > 10) ctx.problem(`under water: the air is ${apart} ticks apart, with ${low} on the server`)
      await server.order(`fill ${spot(at(-1, 0, -1))} ${spot(at(1, 2, 1))} minecraft:air`)
      await same('out of the water', async () => ({ air: [await server.data('Air'), mine.air()] }), 5000)
    } finally {
      mine.stop()
      await server.ask(`effect clear ${me}`)
      await server.ask(`attribute ${me} minecraft:max_health base set 20`)
      await server.ask(`effect give ${me} minecraft:saturation 1 20 true`)
    }
    return { rows }
  }
}
