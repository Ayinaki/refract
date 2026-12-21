import { at } from '../context.js'
import { act, holdings, openBlock } from '../containers.js'
import { clientStack, describe, isNative } from '../items.js'
import { stonecutterRows } from '../recipes.js'

// Each row is pressed once. `has` are results that must be in the list. Copper, tuff, quartz and
// calcite have cuts that some versions with the block itself lack.
const INPUTS = [
  { item: 'stone', has: ['stone_slab', 'stone_stairs', 'stone_bricks', 'stone_brick_wall', 'chiseled_stone_bricks'] },
  { item: 'andesite', has: ['andesite_wall', 'polished_andesite'] },
  { item: 'quartz_block', has: ['quartz_pillar', 'quartz_slab'] },
  { item: 'nether_bricks', has: ['nether_brick_wall'] },
  { item: 'copper_block', has: ['cut_copper', 'cut_copper_slab'] },
  { item: 'tuff', has: [] },
  { item: 'calcite', has: [] }
]

export default {
  name: 'stonecutter',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const pos = at(0, 0, 2)
    const seen = {}
    for (const { item, has } of INPUTS) {
      client.closeWindow()
      await server.order(`clear ${ctx.username}`)
      await ctx.give(36, item, 4)
      const screen = await openBlock(ctx, pos, 'stonecutter', 'stonecutter')
      ctx.touched.clear()
      if (!screen) {
        if (await server.count(item) !== 4) ctx.problem(`the player has ${await server.count(item)} ${item} of 4 after the stonecutter was refused`)
        return 'refused'
      }
      const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, screen)
      await act(ctx, `put in ${item}`, screen, [], () => { click(screen.at(36)); click(0) }, { exact: false })
      const rows = stonecutterRows(protocol, client.recipes, screen.read(0))
      seen[item] = rows.map(r => r.name)
      if (!rows.length) { ctx.problem(`${item}: the stonecutter offers nothing`); continue }
      for (const name of has) if (isNative(protocol, name) && !seen[item].includes(name)) ctx.problem(`${item}: ${name} is not offered`)
      const wrong = []
      for (const [n, row] of rows.entries()) {
        client.write('enchant_item', { windowId: screen.id, enchantment: n })
        const made = () => clientStack(protocol, screen.read(1))
        const right = await ctx.until(() => made()?.name === row.name && made().count === row.count && screen.props.get(0) === n, 700)
        if (!right) wrong.push(`row ${n} shows ${row.count} ${row.name}, and pressing it makes ${describe(made())} with row ${screen.props.get(0)} chosen`)
      }
      if (wrong.length) ctx.problem(`${item}: ${wrong.length} of ${rows.length} rows are wrong: ${wrong.slice(0, 4).join('; ')}`)
      if (item === 'stone') {
        const before = await holdings(ctx)
        const last = clientStack(protocol, screen.read(1))
        await act(ctx, 'take the result', screen, [], () => { click(1); click(screen.at(20)) }, { exact: false })
        const got = (await server.inventory())[20]
        if (got?.name !== last?.name || got?.count !== last?.count) ctx.problem(`the server has ${describe(got)} after taking ${describe(last)}`)
        if ((await holdings(ctx)).stone !== before.stone) ctx.problem('taking the result changed the stone the player carries')
      }
    }
    client.closeWindow()
    await ctx.idle(300)
    return { seen }
  }
}
