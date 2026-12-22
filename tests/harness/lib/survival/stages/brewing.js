import { at } from '../context.js'
import { act, containerDiff, openBlock } from '../containers.js'

export default {
  name: 'brewing',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const water = n => `{Slot:${n}b,id:"minecraft:potion",count:1,components:{"minecraft:potion_contents":{potion:"minecraft:water"}}}`
    // Before 1.9 the window has no fuel slot. Shift clicking the powder fills the server's.
    const hide = ctx.protocol < 107 ? [4] : []
    await ctx.give(36, 'blaze_powder', 5)
    await ctx.give(37, 'nether_wart', 2)
    const screen = await openBlock(ctx, pos, `brewing_stand{Items:[${water(0)},${water(1)}]}`, 'brewing_stand')
    if (!screen) return
    const parts = [{ pos, slots: 5 }]
    const step = (does, fn) => act(ctx, does, screen, parts, fn, { hide, exact: false })
    for (const d of await containerDiff(ctx, screen, parts, hide)) ctx.problem(`opened: ${d}`)
    await step('shift click the fuel', () => client.clickAs(screen.at(36), 0, 1, screen))
    const fuel = await server.blockData(pos, 'Fuel')
    if (!fuel) ctx.problem(`the server's stand has no fuel after a shift click on blaze powder: ${JSON.stringify([...await server.items(pos)])}`)
    if (!hide.length && !await ctx.until(() => screen.props.get(1) === 20, 1000)) ctx.problem(`the fuel bar shows ${screen.props.get(1)}, not 20`)
    await step('put in the wart', () => { client.clickAs(screen.at(37), 0, 0, screen); client.clickAs(3, 1, 0, screen); client.clickAs(screen.at(37), 0, 0, screen) })
    if (!await ctx.until(() => screen.props.get(0) > 0 && screen.props.get(0) < 400, 2000)) ctx.problem(`no brewing time shows: ${JSON.stringify([...screen.props])}`)
    // Twenty seconds of brewing: the first bubbles are enough, the rest is the server's.
    const shown = screen.props.get(0)
    const real = await server.blockData(pos, 'BrewTime')
    if (Math.abs(shown - real) > 20) ctx.problem(`shows ${shown} ticks left, the server has ${real}`)
    if (!await ctx.until(async () => (await server.items(pos)).get(0)?.components['minecraft:potion_contents']?.potion === 'minecraft:awkward', 24000)) ctx.problem('the server never finished the potions')
    await ctx.idle(300)
    for (const d of await containerDiff(ctx, screen, parts, hide)) ctx.problem(`brewed: ${d}`)
    await step('shift click a potion', () => client.clickAs(0, 0, 1, screen))
    client.closeWindow()
    return { props: Object.fromEntries(screen.props) }
  }
}
