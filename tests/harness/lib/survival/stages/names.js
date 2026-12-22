import { describe } from '../context.js'
import { clientStack } from '../items.js'

// Variants that were one item with metadata before 1.13, and items with a damage bar.
const VARIANTS = ['birch_log', 'birch_planks', 'dark_oak_log', 'birch_leaves', 'birch_sapling', 'granite', 'red_wool',
  'lapis_lazuli', 'charcoal', 'orange_stained_glass', 'poppy', 'blue_orchid', 'golden_apple', 'iron_sword', 'chiseled_stone_bricks']

const NAMED = [
  ['iron_sword[custom_name="Excalibur",lore=["Forged in fire","Second line"]]', 1],
  ['birch_planks[custom_name={text:"Red plank",color:"red",italic:false}]', 5],
  ['iron_pickaxe[damage=100,custom_name="Worn"]', 1],
  ['compass[custom_name={text:"",italic:false,extra:[{text:"Server ",color:"#ff5556",bold:true},{text:"menu",color:"gold"}]},' +
    'lore=[{text:"Click to open",color:"gray",italic:false},{text:"",extra:[{text:"» ",color:"dark_gray"},{text:"12 online",color:"#40ff40"}]},"Slanted"]]', 1]
]

export default {
  name: 'names',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const items = [...VARIANTS.map(v => [v, 3]).map(([v, n]) => [v, v === 'iron_sword' ? 1 : n]), ...NAMED]
    for (const [i, [item, count]] of items.entries()) await server.setSlot(9 + i, item, count)
    await ctx.idle(1000)
    const slots = await server.inventory()
    const shown = {}
    for (const [i, [item]] of items.entries()) {
      ctx.check(`${item} in slot ${9 + i}`, slots[9 + i], client.slots()[9 + i])
      shown[item] = describe(clientStack(ctx.protocol, client.slots()[9 + i]))
    }
    // The same item given twice is one stack on both sides.
    for (const expected of [3, 7]) {
      await server.order(`give ${ctx.username} minecraft:spruce_planks ${expected === 3 ? 3 : 4}`)
      const at = (await server.inventory()).findIndex(s => s?.name === 'spruce_planks')
      if (!await ctx.until(() => ctx.shown(at)?.count === expected, 1000)) ctx.problem(`given spruce_planks in slot ${at}: the client shows ${describe(ctx.shown(at))}, not ${expected}`, ctx.packets(/set_slot|set_player_inventory/))
    }
    return { shown }
  }
}
