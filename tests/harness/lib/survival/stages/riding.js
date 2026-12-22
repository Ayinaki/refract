import { at } from '../context.js'
import { act, openScreen } from '../containers.js'

// The inventories of a horse and of a donkey with a chest, opened from the saddle.
const KINDS = [
  { what: 'horse', nbt: 'Tame:1b,equipment:{saddle:{id:"minecraft:saddle",count:1}}', slots: 2 },
  { what: 'donkey', nbt: 'Tame:1b,ChestedHorse:1b,equipment:{saddle:{id:"minecraft:saddle",count:1}},Items:[{Slot:0b,id:"minecraft:stone",count:12}]', slots: 17 }
]

export default {
  name: 'riding',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const p = at(0, 0, 2)
    const seen = {}
    for (const { what, nbt, slots } of KINDS) {
      await server.order(`clear ${ctx.username}`)
      await server.order(`summon minecraft:${what} ${p.x}.5 ${p.y} ${p.z}.5 {NoAI:1b,Silent:1b,${nbt}}`)
      if (!await ctx.until(() => client.entityAt({ x: p.x + 0.5, y: p.y, z: p.z + 0.5 }), 3000)) { ctx.problem(`the ${what} never reached the client`); continue }
      await ctx.give(36, 'iron_horse_armor')
      await server.order(`ride ${ctx.username} mount @e[type=minecraft:${what},limit=1]`)
      await ctx.idle(500)
      // The inventory key in the saddle.
      const screen = await openScreen(ctx, what, () => client.write('entity_action', { entityId: client.selfId(), actionId: 'open_inventory', jumpBoost: 0 }), { kind: 'horse' })
      if (screen) {
        seen[what] = { size: screen.size, title: screen.text() }
        if (screen.size !== slots) ctx.problem(`${what}: the window has ${screen.size} slots of its own, not ${slots}`)
        else {
          const shown = ctx.shownRaw(screen.read(0))
          if (!/saddle/.test(shown)) ctx.problem(`${what}: the saddle slot shows ${shown}`)
          if (what === 'horse') {
            await act(ctx, 'horse, put on its armor', screen, [], () => client.clickAs(screen.at(36), 0, 1, screen), { exact: false })
            const armor = await server.ask(`data get entity @e[type=minecraft:${what},limit=1] equipment.body.id`)
            if (!/iron_horse_armor/.test(armor.join())) ctx.problem(`the server's horse wears no armor: ${armor.join(' / ')}`)
          } else {
            if (!/12 /.test(ctx.shownRaw(screen.read(2)))) ctx.problem(`donkey: the first slot of the chest shows ${ctx.shownRaw(screen.read(2))}, not 12 stone`)
            await act(ctx, 'donkey, take from its chest', screen, [], () => client.clickAs(2, 0, 1, screen), { exact: false })
            if (await server.count('stone') !== 12) ctx.problem(`the server gave ${await server.count('stone')} stone from the donkey, not 12`)
          }
        }
        client.closeWindow()
      }
      await server.order(`ride ${ctx.username} dismount`)
      // Out of the world: killed here it would leave leather for the player to pick up.
      await server.ask(`tp @e[type=minecraft:${what}] 8 -400 8`)
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await ctx.idle(500)
      await ctx.compare(200)
    }
    return { seen }
  }
}
