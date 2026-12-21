import { at } from '../context.js'
import { act, containerDiff, openScreen, shownMenu } from '../containers.js'

// The window properties of every version: fuel left, fuel in all, ticks cooked, ticks to cook.
const KINDS = [['furnace', 'raw_iron', 'iron_ingot', 200], ['blast_furnace', 'raw_iron', 'iron_ingot', 100], ['smoker', 'beef', 'cooked_beef', 100]]

export default {
  name: 'furnaces',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const seen = {}
    for (const [kind, raw, done, total] of KINDS) {
      await server.order(`clear ${ctx.username}`)
      await server.setBlock(pos, 'air')
      await ctx.put(pos, `${kind}[facing=south]`)
      ctx.touched.clear()
      await ctx.give(36, raw, 3)
      await ctx.give(37, 'coal', 4)
      const screen = await openScreen(ctx, kind, () => client.use(pos), { kind: shownMenu(ctx.protocol, kind) })
      if (!screen) continue
      const parts = [{ pos, slots: 3 }]
      const step = (does, fn) => act(ctx, `${kind}, ${does}`, screen, parts, fn, { exact: false })
      // Coal is lit and the client's fuel slot empties by one: two quick clicks, then the comparison.
      await step('put in the food and the fuel', () => { client.clickAs(screen.at(36), 0, 1, screen); client.clickAs(screen.at(37), 0, 1, screen) })
      const lit = await ctx.until(() => screen.props.get(2) > 5 && screen.props.get(0) > 0, 2000)
      const p = n => screen.props.get(n)
      if (!lit) ctx.problem(`${kind}: the window shows no fire or progress: ${JSON.stringify([...screen.props])}`)
      const fuel = kind === 'furnace' ? 1600 : 800
      if (p(1) !== fuel) ctx.problem(`${kind}: the fuel bar is out of ${p(1)}, not ${fuel}`)
      if (p(3) !== total) ctx.problem(`${kind}: the progress bar is out of ${p(3)}, not ${total}`)
      const real = await server.blockData(pos, 'cooking_time_spent')
      if (Math.abs(p(2) - real) > 20) ctx.problem(`${kind}: shows ${p(2)} ticks of progress, the server has ${real}`)
      if (!await ctx.until(() => screen.read(2), (total + 60) * 50)) ctx.problem(`${kind}: no result showed within ${total + 60} ticks`)
      for (const d of await containerDiff(ctx, screen, parts)) ctx.problem(`${kind}, cooked: ${d}`)
      await step('shift click the result', () => client.clickAs(2, 0, 1, screen))
      if (await server.count(done) < 1) ctx.problem(`${kind}: the server gave no ${done}`)
      seen[kind] = Object.fromEntries(screen.props)
      client.closeWindow()
      await ctx.compare(200)
    }
    return { seen }
  }
}
