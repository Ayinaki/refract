import { at } from '../context.js'
import { act, openScreen } from '../containers.js'
import { Keys } from '../player.js'

// The windows of mounts, opened from the saddle, and a nautilus's with the sneak key held, as a client
// that knows no nautilus has to. Before 1.14 the title comes with the window, and it is the mount's name:
// the donkey has a name tag. What an older client has no window for opens as another.
const SADDLE = 'equipment:{saddle:{id:"minecraft:saddle",count:1}}'
const TAME = `Tame:1b,${SADDLE}`
const chested = slot => `${TAME},ChestedHorse:1b,Items:[{Slot:${slot}b,id:"minecraft:stone",count:12}]`
const KINDS = [
  { what: 'horse', nbt: TAME, slots: 2, title: 'Horse', then: armor },
  { what: 'donkey', nbt: `${chested(0)},CustomName:"Eeyore"`, slots: 17, title: 'Eeyore', then: chest(() => 2) },
  { what: 'mule', nbt: chested(0), slots: 17, title: 'Mule', then: chest(() => 2) },
  // Three columns, with the stone in the second row. Up to 1.10 it is a donkey, which has five.
  { what: 'llama', nbt: `${chested(3)},Strength:3`, slots: p => p < 315 ? 17 : 11, title: 'Llama', then: chest(p => p < 315 ? 7 : 5) },
  { what: 'camel', nbt: SADDLE, slots: 2, title: 'Camel' },
  { what: 'nautilus', nbt: `Owner:[I;1,2,3,4],${SADDLE}`, sneak: true, kind: p => p < 774 ? 'hopper' : 'horse', slots: p => p < 774 ? 5 : 2, title: 'Nautilus', then: saddle }
]
const of = (value, protocol) => typeof value === 'function' ? value(protocol) : value
const worn = (ctx, what, slot) => ctx.server.ask(`data get entity @e[type=minecraft:${what},limit=1] equipment.${slot}.id`).then(a => a.join(' / '))

async function armor (ctx, what, screen) {
  await act(ctx, `${what}, put on its armor`, screen, [], () => ctx.client.clickAs(screen.at(36), 0, 1, screen), { exact: false })
  const has = await worn(ctx, what, 'body')
  if (!/iron_horse_armor/.test(has)) ctx.problem(`the server's ${what} wears no armor: ${has}`)
}

function chest (slotOf) {
  return async (ctx, what, screen) => {
    const slot = slotOf(ctx.protocol)
    if (!/12 /.test(ctx.shownRaw(screen.read(slot)))) ctx.problem(`${what}: slot ${slot} shows ${ctx.shownRaw(screen.read(slot))}, not 12 stone`)
    await act(ctx, `${what}, take from its chest`, screen, [], () => ctx.client.clickAs(slot, 0, 1, screen), { exact: false })
    if (await ctx.server.count('stone') !== 12) ctx.problem(`the server gave ${await ctx.server.count('stone')} stone from the ${what}, not 12`)
  }
}

/** Takes the saddle off, clicks where the mount has no slot, and puts the saddle on again. */
async function saddle (ctx, what, screen) {
  const click = (slot, button = 0, mode = 0) => ctx.client.clickAs(slot, button, mode, screen)
  await act(ctx, `${what}, take off its saddle`, screen, [], () => click(0, 0, 1), { exact: false })
  if (await ctx.server.count('saddle') !== 1) ctx.problem(`the server gave ${await ctx.server.count('saddle')} saddles from the ${what}, not 1`)
  if (screen.size > 2) {
    for (const [button, mode] of [[0, 0], [0, 1], [0, 4], [0, 2]]) await act(ctx, `${what}, click a pane in mode ${mode}`, screen, [], () => click(3, button, mode), { exact: false })
  }
  await act(ctx, `${what}, put its saddle on`, screen, [], () => {
    const slot = Array.from({ length: 36 }, (_v, n) => screen.at(9 + n)).find(n => /saddle/.test(ctx.shownRaw(screen.read(n))))
    if (slot === undefined) return ctx.problem(`${what}: no saddle in the player's slots`)
    click(slot)
    click(0)
  }, { exact: false })
  const has = await worn(ctx, what, 'saddle')
  if (!/saddle/.test(has)) ctx.problem(`the server's ${what} wears no saddle: ${has}`)
}

export default {
  name: 'riding',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const p = at(0, 0, 2)
    const keys = new Keys(client)
    const seen = {}
    for (const { what, nbt, slots, title, sneak, kind = 'horse', then } of KINDS) {
      await server.order(`clear ${ctx.username}`)
      await server.order(`summon minecraft:${what} ${p.x}.5 ${p.y} ${p.z}.5 {NoAI:1b,Silent:1b,${nbt}}`)
      const id = await ctx.until(() => client.entityAt({ x: p.x + 0.5, y: p.y, z: p.z + 0.5 }), 3000)
      if (!id) { ctx.problem(`the ${what} never reached the client`); continue }
      if (what === 'horse') await ctx.give(36, 'iron_horse_armor')
      if (sneak) keys.set({ sneak: true })
      else await server.order(`ride ${ctx.username} mount @e[type=minecraft:${what},limit=1]`)
      await ctx.idle(500)
      // The inventory key in the saddle.
      const open = sneak ? () => client.useEntity(id, true) : () => client.write('entity_action', { entityId: client.selfId(), actionId: 'open_inventory', jumpBoost: 0 })
      const screen = await openScreen(ctx, what, open, { kind: of(kind, protocol), title })
      if (screen) {
        seen[what] = { size: screen.size, title: screen.text() }
        const size = of(slots, protocol)
        if (screen.size !== size) ctx.problem(`${what}: the window has ${screen.size} slots of its own, not ${size}`)
        else {
          const shown = ctx.shownRaw(screen.read(0))
          if (!/saddle/.test(shown)) ctx.problem(`${what}: the saddle slot shows ${shown}`)
          await then?.(ctx, what, screen)
        }
        client.closeWindow()
      }
      if (sneak) keys.set({ sneak: false })
      else await server.order(`ride ${ctx.username} dismount`)
      // Out of the world: killed here it would leave leather for the player to pick up.
      await server.ask(`tp @e[type=minecraft:${what}] 8 -400 8`)
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await ctx.idle(500)
      await ctx.compare(200)
    }
    return { seen }
  }
}
