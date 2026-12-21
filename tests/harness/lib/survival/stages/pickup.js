import { at, describe } from '../context.js'
import { clientStack, isEmpty } from '../items.js'

const CASES = [
  { block: 'birch_log', tool: 'iron_axe', drop: 'birch_log' },
  { block: 'birch_log', tool: 'iron_axe', drop: 'birch_log' }, // the second must join the first
  { block: 'oak_log', tool: 'iron_axe', drop: 'oak_log' },
  { block: 'birch_planks', tool: 'iron_axe', drop: 'birch_planks' },
  { block: 'dirt', tool: null, drop: 'dirt' },
  { block: 'stone', tool: 'iron_pickaxe', drop: 'cobblestone' },
  { block: 'granite', tool: 'iron_pickaxe', drop: 'granite' },
  { block: 'red_wool', tool: null, drop: 'red_wool' },
  { block: 'dandelion', tool: null, drop: 'dandelion' },
  { block: 'diamond_ore', tool: 'iron_pickaxe', drop: 'diamond' },
  { block: 'redstone_ore', tool: 'iron_pickaxe', drop: 'redstone' }
]

/** Walks over every item entity and checks the animation, the slot and the merge. */
export async function collect (ctx, name) {
  const { client, server } = ctx
  const target = client.items()[0]
  if (!target) return null
  const before = await server.count(name)
  const mark = client.collects.length
  const mine = () => client.collects.slice(mark).find(c => c.item === target.id)
  for (let tries = 0; tries < 3 && !mine(); tries++) {
    const now = client.items().find(e => e.id === target.id)
    if (!now) break
    await client.walkTo(now.position.x, now.position.z, mine)
    await ctx.until(mine, 700)
  }
  const animation = mine()
  if (!animation) ctx.problem(`${name}: no pickup animation for entity ${target.id}; the server ${await server.count(name) > before ? 'gave the item' : 'never gave it'}`)
  else if (animation.collector !== client.selfId()) ctx.problem(`${name}: the pickup went to entity ${animation.collector}, not the bot (${client.selfId()})`)
  if (animation && !await ctx.until(() => !client.hasEntity(target.id), 1000)) ctx.problem(`${name}: the picked up entity ${target.id} is still in the client's world`)
  return animation
}

export default {
  name: 'pickup',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    // Three away: a drop two away can drift into reach before the console has been asked about it.
    const pos = at(3, 0, 0)
    const rows = []
    for (const { block, tool, drop } of CASES) {
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await ctx.until(() => Math.hypot(client.position().x - 8.5, client.position().z - 8.5) < 0.3)
      // Tools go in the last hotbar slot, out of the way of what is picked up.
      if (tool) await ctx.give(44, tool)
      await client.select(tool ? 8 : 7)
      if (!await ctx.put(pos, block)) continue
      const had = await server.count(drop)
      await client.dig(pos, { ms: client.digMs(pos) })
      const [dropped] = await ctx.until(async () => { const d = await server.drops(); return d.length ? d : null }, 1500) ?? []
      if (!dropped) {
        ctx.problem(`${block}: the server dropped nothing${await server.hasBlock(pos, 'air') ? '' : ', the block is still there'}`)
        await server.setBlock(pos, 'air')
        continue
      }
      if (dropped.name !== drop) ctx.problem(`${block}: the server dropped ${describe(dropped)}, not ${drop}`)
      const entity = await ctx.until(() => client.items().find(e => !isEmpty(e.stack)), 1500)
      if (!entity) ctx.problem(`${block}: the dropped ${drop} never reached the client as an item entity`)
      else ctx.check(`dropped ${drop}`, dropped, entity.stack)
      await collect(ctx, drop)
      const slots = await server.inventory()
      const slot = slots.findIndex(s => s?.name === drop)
      if (slot < 0) ctx.problem(`${drop}: not in the server's inventory after the pickup`)
      else {
        if (slots[slot].count !== had + dropped.count) ctx.problem(`${drop}: the server's slot ${slot} holds ${slots[slot].count}, not ${had + dropped.count}`)
        await ctx.until(() => clientStack(ctx.protocol, client.slots()[slot])?.count === slots[slot].count, 1000)
        ctx.check(`picked up ${drop} in slot ${slot}`, slots[slot], client.slots()[slot])
      }
      rows.push({ block, drop: describe(dropped), entity: describe(entity && clientStack(ctx.protocol, entity.stack)), slot, shown: describe(ctx.shown(slot)) })
    }
    return { note: 'the bot walks with the physics of mineflayer; the pickup itself is the server\'s', rows }
  }
}
