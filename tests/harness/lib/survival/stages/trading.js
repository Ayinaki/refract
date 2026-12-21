import { at } from '../context.js'
import { act, openScreen } from '../containers.js'
import { describe, stackProblems, clientStack } from '../items.js'
import { payload } from '../menu.js'

const OFFERS = [
  { buy: ['emerald', 1], sell: ['bread', 3] },
  { buy: ['wheat', 20], sell: ['emerald', 1] },
  { buy: ['emerald', 2], buyB: ['book', 1], sell: ['crossbow', 1] },
  { buy: ['pale_oak_log', 4], sell: ['copper_ingot', 6] }
]
const tag = ([id, count]) => `{id:"minecraft:${id}",count:${count}}`
const stack = ([name, count]) => ({ name, count, components: {} })

/** Clicks an offer in the list as this version's client does. */
function choose (client, n) {
  if (client.protocol >= 393) client.write('select_trade', { slot: n })
  else client.write('custom_payload', { channel: 'MC|TrSel', data: payload.ints(n) })
}

export default {
  name: 'trading',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const recipes = OFFERS.map(o => `{buy:${tag(o.buy)},${o.buyB ? `buyB:${tag(o.buyB)},` : ''}sell:${tag(o.sell)},maxUses:9,uses:0,rewardExp:1b,xp:1}`)
    await server.order(`summon minecraft:villager ${pos.x}.5 ${pos.y} ${pos.z}.5 {NoAI:1b,Silent:1b,VillagerData:{type:"minecraft:plains",profession:"minecraft:farmer",level:2},Offers:{Recipes:[${recipes.join(',')}]}}`)
    await ctx.give(36, 'emerald', 10)
    await ctx.give(37, 'book', 1)
    const id = await ctx.until(() => client.entityAt({ x: pos.x + 0.5, y: pos.y, z: pos.z + 0.5 }), 3000)
    if (!id) throw new Error('the villager never reached the client')
    const screen = await openScreen(ctx, 'villager', () => client.useEntity(id), { kind: 'merchant' })
    if (!screen) return
    if (!await ctx.until(() => screen.trades?.length, 2000)) return ctx.problem('the window has no trades', ctx.packets(/window|trade|custom_payload/))
    if (screen.trades.length !== OFFERS.length) ctx.problem(`the window has ${screen.trades.length} trades, the villager ${OFFERS.length}`)
    const cost = t => t && ('itemCount' in t || t.present !== undefined || t.blockId !== undefined ? t : { ...t, itemId: t.itemId ?? t.id, itemCount: t.count })
    for (const [n, want] of OFFERS.entries()) {
      const t = screen.trades[n]
      if (!t) continue
      for (const [part, server, raw] of [['takes', want.buy, t.inputItem1], ['takes also', want.buyB, t.inputItem2], ['gives', want.sell, t.outputItem]]) {
        for (const p of stackProblems(ctx.protocol, server ? stack(server) : null, cost(raw))) ctx.problem(`trade ${n + 1} ${part}: ${p}`)
      }
      if (t.tradeDisabled) ctx.problem(`trade ${n + 1} shows as used up`)
    }
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, screen)
    const step = (does, fn) => act(ctx, does, screen, [], fn, { exact: false })
    // The server puts the payment in the window as an offer is chosen. Before 1.14 the client did not
    // expect that, but takes it.
    await step('choose the bread', () => choose(client, 0))
    const bread = await ctx.until(() => screen.read(2), 1500)
    for (const p of stackProblems(ctx.protocol, stack(OFFERS[0].sell), bread)) ctx.problem(`the bread to take: ${p}`)
    await step('take the bread', () => { click(2); click(screen.at(20)) })
    if (await server.count('bread') !== 3) ctx.problem(`the server has ${await server.count('bread')} bread after one trade, not 3`)
    await step('take all there is', () => click(2, 0, 1))
    const bought = await server.count('bread')
    if (bought <= 3) ctx.problem(`a shift click on the result bought nothing more: ${bought} bread`)
    await ctx.idle(200)
    client.closeWindow()
    await ctx.idle(400)
    const [paid, had] = [bought / 3, await server.count('emerald')]
    if (had !== 10 - paid) ctx.problem(`${paid} trades for ${bought} bread left ${had} of 10 emeralds`)
    return { bought, shown: describe(clientStack(ctx.protocol, bread)) }
  }
}
