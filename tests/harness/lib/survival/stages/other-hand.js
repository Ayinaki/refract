import { at, spot } from '../context.js'
import { clientStack } from '../items.js'
import { itemName, places, use } from '../../item-kinds.js'

const OFF = 45
const TORCHES = 5

/** One right click as the player's own game does it: each hand on the block and then in the air, until one did something. */
function rightClick (ctx, pos) {
  const { client, protocol } = ctx
  const sent = []
  for (const hand of [0, 1]) {
    const shown = clientStack(protocol, client.slots()[hand ? OFF : 36])
    const name = shown && itemName(shown.name, protocol)
    client.press(hand, pos)
    sent.push(`${hand}: ${name} on the block`)
    if (name && places(name)) {
      // The game takes one off its own count at once.
      if (client.bot) client.bot.inventory.slots[hand ? OFF : 36].count--
      else client.inventory[hand ? OFF : 36] = { ...client.inventory[hand ? OFF : 36], itemCount: client.inventory[hand ? OFF : 36].itemCount - 1 }
      break
    }
    if (!name) continue
    client.press(hand)
    sent.push(`${hand}: ${name} in the air`)
    if (use(name, protocol)) break
  }
  return sent
}

export default {
  name: 'other-hand',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    if (protocol < 107) return { skipped: '1.8 has one hand' }
    const rows = []
    const ground = at(2, -1, 0)
    const spots = [ground, at(2, 0, 0), at(2, 1, 0)]
    for (const [item, bottom, middle] of [
      ['lantern', 'grass_block', 'air'], ['candle', 'grass_block', 'air'],
      ['honeycomb', 'copper_block', 'air'], ['raw_copper', 'grass_block', 'air'], 
      ['stone', 'grass_block', 'air']
    ]) {
      await server.order(`clear ${ctx.username}`)
      for (const [i, b] of [bottom, middle, 'air'].entries()) await server.order(`setblock ${spot(spots[i])} minecraft:${b}`)
      await ctx.give(36, item, 5)
      await server.order(`item replace entity ${ctx.username} weapon.offhand with minecraft:torch ${TORCHES}`)
      await client.select(0)
      await ctx.idle(300)
      const from = Date.now()
      const sent = rightClick(ctx, middle === 'air' ? spots[0] : spots[1])
      await ctx.idle(700)
      const thinks = clientStack(protocol, client.slots()[OFF])?.count
      const now = []
      for (const p of spots) for (const b of ['grass_block', 'copper_block', 'waxed_copper_block', 'short_grass', 'air', 'lantern', 'candle', 'torch', 'wall_torch', 'stone']) if (await server.hasBlock(p, b)) now.push(b)
      rows.push({ item, middle, thinks, sent, now, left: [await server.count(item), await server.count('torch')], packets: ctx.packets(/set_slot|set_player_inv|block_change|window_items|ackn/, from, 20) })
    }
    await server.order(`clear ${ctx.username}`)
    await server.ask('kill @e[type=!minecraft:player]')
    return { rows }
  }
}
