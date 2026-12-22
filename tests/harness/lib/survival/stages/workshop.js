import { at } from '../context.js'
import { act, holdings, openBlock, shownMenu } from '../containers.js'
import { describe } from '../items.js'

// Blocks whose window many clients lack. `slots` go in, `result` comes out of slot `out`, after
// pressing `button` where the window has a list to choose from. `min` is the oldest version whose
// own window can do it; older ones may get a stand-in or none, and lose nothing.
const KINDS = [
  { what: 'grindstone', menu: 'grindstone', block: 'grindstone[face=floor]', slots: [['iron_sword[enchantments={sharpness:2}]', 1]], out: 2, result: 'iron_sword', min: 47 },
  { what: 'loom', menu: 'loom', block: 'loom', slots: [['white_banner', 1], ['red_dye', 1]], button: 1, out: 3, result: 'white_banner', min: 47 },
  { what: 'loom with a pattern', menu: 'loom', block: 'loom', slots: [['yellow_banner', 1], ['blue_dye', 1], ['creeper_banner_pattern', 1]], button: 0, out: 3, result: 'yellow_banner', min: 47 },
  { what: 'cartography table', menu: 'cartography_table', block: 'cartography_table', slots: ['filled_map', 'paper'], out: 2, result: 'filled_map', min: 47 },
  { what: 'smithing table', menu: 'smithing', block: 'smithing_table', slots: [['netherite_upgrade_smithing_template', 1], ['diamond_sword', 1], ['netherite_ingot', 1]], out: 3, result: 'netherite_sword', min: 762 }
]

export default {
  name: 'workshop',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const pos = at(0, 0, 2)
    const seen = {}
    for (const { what, menu, block, slots, button, out, result: makes, min } of KINDS) {
      client.closeWindow()
      await server.order(`clear ${ctx.username}`)
      await server.setBlock(pos, 'air')
      if (what === 'cartography table') {
        // A map that exists: an empty one is drawn by using it.
        await ctx.give(36, 'map')
        client.useItem()
        const drawn = await ctx.until(async () => (await server.inventory())[36]?.name === 'filled_map', 2000)
        if (!drawn) ctx.problem(`${what}: using an empty map drew none`)
        await ctx.give(37, 'paper')
      } else for (const [n, [item, count]] of slots.entries()) await ctx.give(36 + n, item, count)
      const before = JSON.stringify(await holdings(ctx))
      const screen = await openBlock(ctx, pos, block, menu)
      ctx.touched.clear()
      seen[what] = screen ? `${screen.kind} "${screen.text()}"` : 'refused'
      if (screen) {
        const click = (slot, b = 0, mode = 0) => client.clickAs(slot, b, mode, screen)
        const step = (does, fn) => act(ctx, `${what}, ${does}`, screen, [], fn, { exact: false })
        await step('put the items in', () => slots.forEach((_s, n) => { click(screen.at(36 + n)); click(n) }))
        // Before 1.14 the loom's patterns are banners in a chest, and a click on one chooses it.
        const chest = screen.kind === 'generic_9x6'
        const result = chest ? 8 : out
        if (chest) {
          const choice = await ctx.until(() => screen.read(9 + button), 1500)
          if (!choice) ctx.problem(`${what}: no pattern to choose shows`)
          await step('choose a pattern', () => click(9 + button))
          if (client.cursor()) ctx.problem(`${what}: the pattern stays on the cursor`)
          const looks = raw => JSON.stringify(raw?.nbtData ?? null)
          if (!await ctx.until(() => looks(screen.read(result)) === looks(choice), 1500)) ctx.problem(`${what}: chose ${looks(choice)}, and the result is ${looks(screen.read(result))}`)
        } else if (button !== undefined && protocol >= min) {
          client.write('enchant_item', { windowId: screen.id, enchantment: button })
          await ctx.idle(300)
        }
        const made = await ctx.until(() => screen.read(result), 1500)
        if (!made && protocol >= min) ctx.problem(`${what}: no result shows`)
        if (made) {
          await step('take the result', () => { click(result); click(screen.at(20)) })
          const got = (await server.inventory())[20]
          if (got?.name !== makes) ctx.problem(`${what}: the server has ${describe(got)} after taking the result, not ${makes}`)
          else if (menu === 'loom' && !got.components['minecraft:banner_patterns']?.length) ctx.problem(`${what}: the banner has no pattern`)
          seen[what] += `, gave ${describe(got)}`
        } else {
          client.closeWindow()
          await ctx.idle(400)
          const after = JSON.stringify(await holdings(ctx))
          if (after !== before) ctx.problem(`${what}: had ${before}, has ${after} after closing`)
        }
        client.closeWindow()
        await ctx.idle(300)
      }
      await ctx.compare(200)
    }

    // The crafter, its slots switched off by a click on an empty one.
    await server.order(`clear ${ctx.username}`)
    await server.setBlock(pos, 'air')
    await ctx.give(36, 'oak_planks', 8)
    let screen = await openBlock(ctx, pos, 'crafter', 'crafter_3x3')
    ctx.touched.clear()
    if (screen) {
      await act(ctx, 'crafter, put in planks', screen, [{ pos, slots: 9 }], () => {
        client.clickAs(screen.at(36), 0, 0, screen)
        for (const n of [1, 4]) client.clickAs(n, 1, 0, screen)
        client.clickAs(screen.at(36), 0, 0, screen)
      }, { exact: false })
      if (screen.kind === 'crafter_3x3' && !await ctx.until(() => /4 stick/.test(ctx.shownRaw(screen.read(45))), 1500)) ctx.problem(`crafter: the preview shows ${ctx.shownRaw(screen.read(45))}, not 4 stick`)
      if (screen.kind === 'crafter_3x3') {
        client.write('set_slot_state', { slot_id: 8, window_id: screen.id, state: false })
        if (!await ctx.until(() => screen.props.get(8) === 1, 1500)) ctx.problem(`crafter: slot 8 switched off shows as ${screen.props.get(8)}`)
      }
      client.closeWindow()
      seen.crafter = screen.kind
    }

    // A chest on a jukebox has a window of its own from 26.4.
    await server.setBlock(at(0, 0, 3), 'jukebox')
    screen = await openBlock(ctx, at(0, 1, 3), 'chest[facing=south]{Items:[{Slot:0b,id:"minecraft:stone",count:3}]}', 'jukebox')
    ctx.touched.clear()
    seen['chest on a jukebox'] = screen ? screen.kind : `none, shown as ${shownMenu(protocol, 'jukebox')}`
    if (screen && !/^3 stone/.test(ctx.shownRaw(screen.read(0)))) ctx.problem(`chest on a jukebox: slot 0 shows ${ctx.shownRaw(screen.read(0))}, not 3 stone`)
    client.closeWindow()
    return { seen }
  }
}
