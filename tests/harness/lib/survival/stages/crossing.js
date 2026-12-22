// The server changes a slot just as the player clicks it, and the two packets cross on the way: the click is made
// on the old stack, and the new one arrives after it. The answer has to put every slot and the cursor right.
import { inventoryDiff } from '../compare.js'
import { clientStack } from '../items.js'

/** Slot, button and mode of each click. The logs are in slot 20. */
export const KINDS = {
  'left click': [20, 0, 0],
  'right click': [20, 1, 0],
  'shift click': [20, 0, 1],
  'number key': [20, 3, 2],
  'drop key': [20, 0, 4]
}

export default {
  name: 'crossing',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const rows = {}
    for (const [kind, click] of Object.entries(KINDS)) {
      client.closeInventory()
      await server.ask(`clear ${ctx.username}`)
      await server.ask('kill @e[type=minecraft:item]')
      await ctx.until(() => client.slots().every(s => ctx.shownRaw(s) === 'nothing'), 1500)
      await ctx.give(20, 'birch_log', 10)
      const start = Date.now()
      client.listen(false)
      try {
        await server.setSlot(20, 'birch_log', 24)
        await client.clickAs(...click)
        // The click has reached the server when the client hears of the change.
        await ctx.idle(200 + (ctx.options.latency ?? 0))
      } finally { client.listen(true) }
      const wrong = async () => inventoryDiff(protocol, await server.inventory(), client.slots()).map(d => `slot ${d.slot}: ${d.problem}`)
      await ctx.idle(200 + (ctx.options.latency ?? 0))
      await ctx.until(async () => !(await wrong()).length, 1500)
      const left = await wrong()
      const held = clientStack(protocol, client.cursor())?.count
      if (held) {
        await client.clickAs(31, 0, 0)
        await ctx.until(async () => (await server.inventory())[31], 1000)
        const put = (await server.inventory())[31]
        if (put?.count !== held) left.push(`the client showed ${held} on the cursor, the server had ${put?.count ?? 0}`)
      }
      const drops = (await server.drops()).reduce((n, d) => n + d.count, 0)
      const have = Object.values(await server.inventory()).reduce((n, s) => n + (s?.count ?? 0), drops)
      if (have !== 24) left.push(`the server has ${have} logs, not 24`)
      rows[kind] = left.length ? left : 'right'
      if (left.length) ctx.problem(`${kind}: ${left.join('; ')}`, ctx.packets(/window_click|set_slot|window_items|set_cursor|set_player_inventory/, start, 12))
    }
    client.closeInventory()
    await server.ask(`clear ${ctx.username}`)
    return rows
  }
}
