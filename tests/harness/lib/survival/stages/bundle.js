import { act } from '../containers.js'

// A bundle in the player's own window, by the clicks the newest version has for it: with a stack on the
// cursor a left click puts it in, and with nothing there a right click takes the last one out. With the
// bundle itself on the cursor they go for what is under it. From 1.17 to 1.21.1 it is the right click that puts
// something in, and the left one changes the two round. Clients before 1.17 think it is an ordinary item, and the
// server puts right what they show.
export default {
  name: 'bundle',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const { mine } = client
    const into = ctx.protocol >= 755 && ctx.protocol < 768 ? 1 : 0
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, mine)
    const step = (does, fn) => act(ctx, does, mine, [], fn, { exact: false })
    const text = list => list.map(s => `${s.count} ${s.name}`).join(', ') || 'nothing'
    const inside = tag => (tag?.components['minecraft:bundle_contents'] ?? []).map(s => ({ name: String(s.id).replace('minecraft:', ''), count: Number(s.count ?? 1) }))
    const seen = []
    const expect = async (when, slot, want, slots = {}) => {
      const own = await server.inventory()
      const got = own[slot]?.name === 'bundle' ? text(inside(own[slot])) : `no bundle but ${own[slot]?.name ?? 'nothing'}`
      seen.push(got)
      if (got !== want) ctx.problem(`${when}: the server's bundle holds ${got}, not ${want}`)
      for (const [n, stack] of Object.entries(slots)) {
        const has = own[n] ? `${own[n].count} ${own[n].name}` : 'nothing'
        if (has !== stack) ctx.problem(`${when}: the server has ${has} in slot ${n}, not ${stack}`)
      }
    }

    await ctx.give(36, 'bundle')
    await ctx.give(37, 'stone', 20)
    await ctx.give(38, 'oak_log', 5)
    await step('put stone in the bundle', () => { click(37); click(36, into) })
    await expect('stone put in', 36, '20 stone', { 37: 'nothing' })
    await step('put logs in the bundle', () => { click(38); click(36, into) })
    await expect('logs put in', 36, '5 oak_log, 20 stone', { 38: 'nothing' })
    await step('take the logs out', () => click(36, 1))
    await step('put them down', () => click(39))
    await expect('logs taken out', 36, '20 stone', { 39: '5 oak_log' })
    await step('take the bundle and click the logs with it', () => { click(36); click(39, into) })
    await step('put the bundle down', () => click(40))
    await expect('logs picked up with the bundle', 40, '5 oak_log, 20 stone', { 36: 'nothing', 39: 'nothing' })
    await step('empty a stack from the bundle into a slot', () => { click(40); click(41, 1); click(40) })
    await expect('logs put down from the bundle', 40, '20 stone', { 41: '5 oak_log' })
    // The other button changes a bundle and a stack round, except before 1.17, where both do for the player.
    if (ctx.protocol >= 755) {
      await step('change the bundle and the logs round', () => { click(41); click(40, 1 - into); click(41) })
      await expect('changed round', 41, '20 stone', { 40: '5 oak_log' })
      await step('and back', () => { click(41); click(40, 1 - into); click(41) })
      await expect('changed back', 40, '20 stone', { 41: '5 oak_log' })
    }
    // An ordinary click, a shift click and a number key move it with what it holds.
    await step('move the bundle about', () => click(40, 0, 1))
    const moved = (await server.inventory()).findIndex(s => s?.name === 'bundle')
    await step('and into the hotbar with a number key', () => click(moved, 4, 2))
    await expect('moved', 40, '20 stone')
    if (await server.count('bundle') !== 1) ctx.problem(`the server has ${await server.count('bundle')} bundles, not 1`)
    return { seen }
  }
}
