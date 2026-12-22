import { at } from '../context.js'
import { act, closeChecked, containerDiff, holdings, openScreen, shownMenu } from '../containers.js'

const HELD = '{Items:[{Slot:0b,id:"minecraft:stone",count:40},{Slot:1b,id:"minecraft:ender_pearl",count:16},{Slot:3b,id:"minecraft:iron_pickaxe",count:1,components:{"minecraft:damage":7}},{Slot:4b,id:"minecraft:stone",count:5}]'

const ENDER = { ender: true }

// Every block that only stores. `blocks` are the server's, `menu` its window.
const KINDS = [
  { what: 'chest', menu: 'generic_9x3', slots: 27, block: 'chest[facing=south]' },
  { what: 'double chest', menu: 'generic_9x6', slots: 27, block: 'chest[facing=south,type=right]', other: 'chest[facing=south,type=left]' },
  { what: 'named chest', menu: 'generic_9x3', slots: 27, block: 'chest[facing=south]', name: 'Loot' },
  { what: 'barrel', menu: 'generic_9x3', slots: 27, block: 'barrel[facing=up]' },
  { what: 'shulker box', menu: 'shulker_box', slots: 27, block: 'shulker_box[facing=up]' },
  { what: 'dyed shulker box', menu: 'shulker_box', slots: 27, block: 'red_shulker_box[facing=up]' },
  { what: 'copper chest', menu: 'generic_9x3', slots: 27, block: 'copper_chest[facing=south]' },
  { what: 'ender chest', menu: 'generic_9x3', slots: 27, block: 'ender_chest[facing=south]', holds: ENDER },
  { what: 'hopper', menu: 'hopper', slots: 5, block: 'hopper[facing=down,enabled=false]' },
  { what: 'dispenser', menu: 'generic_3x3', slots: 9, block: 'dispenser[facing=up]' },
  { what: 'dropper', menu: 'generic_3x3', slots: 9, block: 'dropper[facing=up]' }
]

export default {
  name: 'storage',
  timeoutMs: 240000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const beside = at(1, 0, 2)
    const opened = {}
    for (const { what, menu, slots, block, other, name, holds = pos } of KINDS) {
      await server.order(`clear ${ctx.username}`)
      await server.setBlock(pos, 'air')
      await server.setBlock(beside, 'air')
      // The right half's slots come first, and it is the western one of a chest facing south.
      if (other) await server.setBlock(beside, other)
      if (holds === ENDER) {
        await ctx.put(pos, block)
        for (const [slot, item] of [[0, 'stone 40'], [1, 'ender_pearl 16'], [3, 'iron_pickaxe[damage=7]'], [4, 'stone 5']]) await server.order(`item replace entity ${ctx.username} enderchest.${slot} with minecraft:${item}`)
      } else await ctx.put(pos, `${block}${HELD}${name ? `,CustomName:"${name}"` : ''}}`)
      ctx.touched.clear()
      await ctx.give(36, 'dirt', 10)
      await ctx.give(20, 'birch_log', 30)
      const parts = other ? [{ pos, slots }, { pos: beside, slots }] : [{ pos: holds, slots }]
      const screen = await openScreen(ctx, what, () => client.use(pos), { kind: shownMenu(ctx.protocol, menu), title: name })
      if (!screen) continue
      opened[what] = `${screen.kind} "${screen.text()}"`
      for (const d of await containerDiff(ctx, screen, parts)) ctx.problem(`${what}, opened: ${d}`)
      const blocks = parts.map(p => p.pos)
      const before = await holdings(ctx, blocks)
      const mine = n => screen.at(n)
      const click = (slot, button, mode) => () => client.clickAs(slot, button, mode, screen)
      const step = (does, fn, options) => act(ctx, `${what}, ${does}`, screen, parts, fn, options)

      await step('take a stack', click(0, 0, 0))
      await step('put it down', click(mine(37), 0, 0))
      await step('take half', click(mine(37), 1, 0))
      await step('put one', click(2, 1, 0))
      await step('put the rest on another stack', click(4, 0, 0))
      await step('shift out', click(3, 0, 1))
      await step('shift in', click(mine(20), 0, 1))
      await step('number key', click(1, 0, 2))
      await step('number key into an empty slot', click(1, 5, 2))
      await step('take for a drag', click(mine(37), 0, 0))
      await step('drag a share', () => client.drag([0, 1, mine(30)], 0, screen))
      await step('collect', click(mine(31), 0, 6), { exact: false })
      if (client.cursor()) await step('drag one each', () => client.drag([mine(31), mine(32), mine(33)], 1, screen))
      if (client.cursor()) await step('put the rest away', click(mine(34), 0, 0))
      await closeChecked(ctx, what, before, blocks)
      await ctx.compare(200)
    }
    return { opened }
  }
}
