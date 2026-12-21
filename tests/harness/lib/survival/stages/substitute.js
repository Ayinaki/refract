import { at, describe } from '../context.js'
import { clientStack, isEmpty, isNative } from '../items.js'
import { collect } from './pickup.js'

// Newest last: the first one the client lacks is used. The second name is what a player should read.
const CANDIDATES = [['leaf_litter', 'Leaf Litter'], ['calcite_slab', 'Calcite Slab']]

export default {
  name: 'substitute',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const [item, title] = CANDIDATES.find(([name]) => !isNative(ctx.protocol, name)) ?? []
    if (!item) return { skipped: 'this client has every item of the server' }
    const shown = {}
    const note = (what, raw) => { shown[what] = describe(clientStack(ctx.protocol, raw)) }
    await ctx.give(36, item, 5)
    note('slot', client.slots()[36])
    const first = ctx.shown(36)
    if (first && (first.customName ?? first.itemName) !== title) ctx.problem(`${item} shows as ${describe(first)}, without its real name "${title}"`)

    await client.dropHeld(false)
    const [dropped] = await ctx.until(async () => { const d = await server.drops(); return d.length ? d : null }, 1500) ?? []
    const entity = await ctx.until(() => client.items().find(e => !isEmpty(e.stack)), 1500)
    if (!dropped) ctx.problem(`${item}: the server dropped nothing`)
    else if (!entity) ctx.problem(`${item}: the dropped item never reached the client`)
    else {
      ctx.check(`dropped ${item}`, dropped, entity.stack)
      note('entity', entity.stack)
      const label = clientStack(ctx.protocol, entity.stack)
      if (first && label && label.name !== first.name) ctx.problem(`${item} is ${first.name} in a slot and ${label.name} on the ground`)
      await ctx.idle(2100) // a thrown item cannot be picked up for two seconds
      await collect(ctx, item)
      if (await server.count(item) !== 5) ctx.problem(`${item}: the server holds ${await server.count(item)} after the pickup, not 5`)
      if (!await ctx.until(() => ctx.shown(36)?.count === 5, 1000)) ctx.problem(`${item}: picked up again, the client's stack is ${describe(ctx.shown(36))}, not 5`)
      note('merged', client.slots()[36])
    }

    await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    await ctx.idle(300)
    const pos = at(2, 0, 0)
    ctx.touch(pos, item)
    await client.place({ ...pos, y: pos.y - 1 }, 1)
    if (!await ctx.until(() => server.hasBlock(pos, item), 1000)) ctx.problem(`${item}: the server never placed it`)
    await ctx.idle(500)
    shown.placed = client.block(pos)?.name
    return { item, shown }
  }
}
