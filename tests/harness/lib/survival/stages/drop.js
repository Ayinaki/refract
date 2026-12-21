import { describe } from '../context.js'
import { clientStack, isEmpty } from '../items.js'

const ITEM = 'birch_log'

// A person clicks at most every other tick. The fast-clicks stage is about quicker ones.
const clicks = (ctx, ...list) => list.reduce((p, c) => p.then(() => ctx.client.click(...c)).then(() => ctx.idle(120)), Promise.resolve())

export default {
  name: 'drop',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client } = ctx
    const ways = [
      { way: 'one from the held stack', slot: 36, lost: 1, act: () => client.dropHeld(false) },
      { way: 'the whole held stack', slot: 36, lost: 16, act: () => client.dropHeld(true) },
      { way: 'a click outside the window', slot: 36, lost: 16, act: () => clicks(ctx, [36], [-999]) },
      { way: 'one by a right click outside', slot: 37, lost: 1, act: () => clicks(ctx, [37], [-999, 1], [37]) },
      { way: 'from a slot outside the hotbar', slot: 20, lost: 16, act: () => clicks(ctx, [20], [-999]) }
    ]
    const rows = []
    for (const { way, slot, lost, act } of ways) {
      await server.ask(`clear ${ctx.username}`)
      await server.ask('kill @e[type=minecraft:item]')
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await client.select(0)
      await ctx.until(() => client.items().length === 0)
      await ctx.give(slot, ITEM, 16)
      const start = Date.now()
      const problems = ctx.problems.length
      try { await act() } catch (e) { ctx.problem(`${way}: ${e.message}`) }
      client.closeInventory()
      const dropped = await ctx.until(async () => { const d = await server.drops(); return d.length ? d : null }, 1500) ?? []
      const total = dropped.reduce((n, s) => n + s.count, 0)
      if (total !== lost) ctx.problem(`${way}: the server dropped ${total} items, not ${lost}`)
      const left = await server.count(ITEM)
      if (left !== 16 - lost) ctx.problem(`${way}: the server's inventory holds ${left} afterwards, not ${16 - lost}`)
      const entity = await ctx.until(() => client.items().find(e => !isEmpty(e.stack)), 1500)
      if (dropped.length) {
        if (!entity) ctx.problem(`${way}: no item entity reached the client`)
        else ctx.check(`${way}, on the ground`, dropped[0], entity.stack)
      }
      rows.push({ way, entity: describe(entity && clientStack(ctx.protocol, entity.stack)), left })
      const known = ctx.problems.length
      await ctx.compare()
      for (const p of ctx.problems.slice(known)) p.problem = `${way}: ${p.problem}`
      if (ctx.problems.length > problems) ctx.problems.at(-1).evidence ??= ctx.packets(/block_dig|set_slot|set_player_inventory|window_items|transaction/, start)
    }
    return { rows }
  }
}
