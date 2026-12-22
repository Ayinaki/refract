import { at } from '../context.js'
import { containerDiff, holdings, openScreen } from '../containers.js'

const WINDOWS = 105

// Every way a window ends, with a stack still on the cursor.
export default {
  name: 'closing',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const pos = at(0, 0, 2)
    const start = async (block, kind) => {
      await server.order(`clear ${ctx.username}`)
      await server.setBlock(pos, 'air')
      await server.ask('kill @e[type=minecraft:item]')
      await ctx.put(pos, block)
      ctx.touched.clear()
      await ctx.give(36, 'dirt', 10)
      const screen = await openScreen(ctx, block, () => client.use(pos), { kind })
      if (!screen) return null
      client.clickAs(screen.at(36), 1, 0, screen)
      await ctx.idle(200)
      return screen
    }
    const after = async (what, closes, { gone = 0 } = {}) => {
      if (closes && !await ctx.until(() => !client.screen, 2000)) { ctx.problem(`${what}: the window stayed open`); client.closeWindow() }
      await ctx.idle(600)
      const have = await holdings(ctx)
      if ((have.dirt ?? 0) !== 10 - gone) ctx.problem(`${what}: ${have.dirt ?? 0} dirt left of 10`)
      if (client.cursor()) ctx.problem(`${what}: something is still on the cursor`)
      await ctx.compare(200)
    }

    const chest = 'chest[facing=south]'
    if (await start(chest, 'generic_9x3')) { client.closeWindow(); await after('closed by the player', false) }
    if (await start(chest, 'generic_9x3')) { await server.setBlock(pos, 'air'); await after('the chest breaks', true) }
    if (await start('crafting_table', 'crafting')) {
      client.clickAs(5, 0, 0, client.screen)
      await ctx.idle(200)
      await server.setBlock(pos, 'air')
      await after('the crafting table breaks with a full grid', true)
    }
    if (await start(chest, 'generic_9x3')) {
      await server.order(`tp ${ctx.username} 8.5 -60 -14.5 0 0`)
      await after('taken far away', true)
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
      await ctx.idle(500)
    }

    // One window straight after another, without closing the first.
    const beside = at(2, 0, 2)
    await server.setBlock(beside, 'barrel{Items:[{Slot:2b,id:"minecraft:stone",count:9}]}')
    if (await start(chest, 'generic_9x3')) {
      const second = await openScreen(ctx, 'a second window', () => client.use(beside), { kind: 'generic_9x3' })
      if (second) for (const d of await containerDiff(ctx, second, [{ pos: beside, slots: 27 }])) ctx.problem(`a second window: ${d}`)
      client.closeWindow()
      await after('a second window', false)
    }

    // Windows are numbered to 100 and then from 1 again. The title of a crafting table is short.
    await server.order(`clear ${ctx.username}`)
    await ctx.put(pos, 'crafting_table')
    for (let n = 1; n <= WINDOWS; n++) {
      const { opened } = client.screens
      client.use(pos)
      if (!await ctx.until(() => client.screens.opened !== opened && client.screen, 2000)) { ctx.problem(`window ${n} of ${WINDOWS} in a row: it did not open`); break }
      client.closeWindow()
    }

    // Dying drops everything, the cursor's stack too.
    if (await start(chest, 'generic_9x3')) {
      await server.order(`kill ${ctx.username}`)
      if (!await ctx.until(() => !client.screen, 3000)) ctx.problem('death: the window stayed open')
      if (!await ctx.until(async () => !client.dead() && await server.data('Health') > 0, 6000)) ctx.problem('death: the client did not respawn')
      await ctx.idle(1000)
      if (client.cursor()) ctx.problem('death: something is still on the cursor')
      await ctx.compare(300)
    }
  }
}
