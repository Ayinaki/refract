// Hitting something and being hit. The server works out the damage from how long the attack has
// charged, so the same sword must do the same to the same animal whatever the client's version.
import { HOME } from '../context.js'
import { entityData, hit, listen, summon } from '../entities.js'

/** An iron sword does 6, once it has charged for 12.5 ticks. */
const SWORD = 6
const CHARGED = 800
const TOUGH = 200
const round = n => Math.round(n * 100) / 100

export default {
  name: 'fight',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client } = ctx
    const latency = ctx.options.latency ?? 0
    const heard = listen(client)
    try {
      await ctx.give(36, 'iron_sword')
      const [x, z] = [HOME.x + 0.5, HOME.z + 0.5]
      const cow = await summon(ctx, heard, 'cow', { x, z: z + 2 })
      await server.order(`attribute ${cow.selector} minecraft:max_health base set ${TOUGH}`)
      await server.order(`data merge entity ${cow.selector} {Health:${TOUGH}f}`)
      const beside = await summon(ctx, heard, 'chicken', { x: x + 1, z: z + 2 })

      const rows = []
      for (let n = 0; n < 3; n++) {
        await ctx.idle(CHARGED)
        const before = [await cow.health(), await beside.health()]
        const start = Date.now()
        hit(client, cow.id)
        await ctx.until(async () => await cow.health() < before[0], 500 + latency)
        await ctx.idle(100 + latency)
        const told = heard.since(start, /^(entity_status|damage_event)$/).some(p => p.data.entityId === cow.id && (p.name === 'damage_event' || p.data.entityStatus === 2))
        rows.push({ damage: round(before[0] - await cow.health()), swept: round(before[1] - await beside.health()), told })
      }
      const damage = rows.map(r => r.damage)
      if (damage.some(d => d !== SWORD)) ctx.problem(`a charged iron sword did ${damage.join(', ')} damage, not ${SWORD}`)
      // The chicken has 4 health and loses 1 to each sweep.
      if (rows.some(r => r.swept !== 1)) ctx.problem(`a charged hit swept ${rows.map(r => r.swept).join(', ')} off the animal beside, not 1`)
      if (rows.some(r => !r.told)) ctx.problem('the client was never told that the animal was hurt', ctx.packets(/entity_status|damage_event/))

      // Both sides have the same health after a blow.
      const zombie = await summon(ctx, heard, 'zombie', { x, z: z - 3 })
      const start = Date.now()
      await server.order(`damage ${ctx.username} 4 minecraft:mob_attack by ${zombie.selector}`)
      const shown = await ctx.until(() => heard.since(start, /^update_health$/).at(-1)?.data.health, 1000 + latency)
      const health = await entityData(server, ctx.username, 'Health')
      if (shown !== health) ctx.problem(`the client shows ${shown} health after a zombie's blow, the server has ${health}`)
      if (!heard.since(start, /^entity_velocity$/).some(p => p.data.entityId === client.selfId())) ctx.problem('the blow did not push the player')
      return { damage, swept: rows.map(r => r.swept), health }
    } finally {
      heard.stop()
      await server.ask(`effect give ${ctx.username} minecraft:instant_health 1 5 true`)
    }
  }
}
