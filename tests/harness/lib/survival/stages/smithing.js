import { at } from '../context.js'
import { act, closeChecked, holdings, openBlock } from '../containers.js'
import { clientStack, describe } from '../items.js'

const UPGRADE = ['netherite_upgrade_smithing_template', 'diamond_sword', 'netherite_ingot']
const TRIM = ['coast_armor_trim_smithing_template', 'iron_chestplate', 'redstone']

// Netherite upgrades and armor trims. A client before 1.19.4 plays them in a hopper: the template, the
// thing to change and the material in the first three slots, a pane in the fourth and the result in the last.
export default {
  name: 'smithing',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const pos = at(0, 0, 2)
    let screen, out
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, screen)
    const step = (what, fn) => act(ctx, what, screen, [], fn, { exact: false })

    /** Opens the table with these things in the hotbar. */
    const start = async (things, counts = []) => {
      client.closeWindow()
      await server.order(`clear ${ctx.username}`)
      await ctx.idle(200)
      for (const [n, item] of things.entries()) await ctx.give(36 + n, item, counts[n] ?? 1)
      screen = await openBlock(ctx, pos, 'smithing_table', 'smithing')
      ctx.touched.clear()
      out = screen?.kind === 'hopper' ? 4 : 3
      return screen
    }
    const shows = async (what, name) => {
      const made = await ctx.until(() => screen.read(out), 1500)
      if (!made) { ctx.problem(`${what}: no result shows`); return false }
      const seen = clientStack(protocol, made)
      if (protocol >= 735 && name && seen.name !== name) ctx.problem(`${what}: the result shows as ${describe(seen)}, not ${name}`)
      return true
    }
    const has = async (what, slot, name, part) => {
      const got = slot === null ? (await server.inventory()).find(s => s?.name === name) : (await server.inventory())[slot]
      if (got?.name !== name) ctx.problem(`${what}: the server has ${describe(got)}, not ${name}`)
      else if (part && !got.components[part]) ctx.problem(`${what}: the ${name} has no ${part}`)
    }

    // An upgrade, each thing carried to its slot, the result to a slot of the player's.
    if (!await start(UPGRADE)) return
    await step('put in an upgrade', () => UPGRADE.forEach((_item, n) => { click(screen.at(36 + n)); click(n) }))
    if (await shows('an upgrade', 'netherite_sword')) {
      await step('take the netherite sword', () => { click(out); click(screen.at(20)) })
      await has('an upgrade', 20, 'netherite_sword')
      const left = JSON.stringify(await holdings(ctx))
      if (left !== '{"netherite_sword":1}') ctx.problem(`an upgrade: the player is left with ${left}`)
    }

    // A trim by shift clicks, the armor first, and one material more than it takes.
    if (!await start(TRIM, [1, 1, 3])) return
    for (const n of [1, 2, 0]) await step(`shift click the ${TRIM[n]}`, () => click(screen.at(36 + n), 0, 1))
    if (await shows('a trim', 'iron_chestplate')) {
      await step('shift click the trimmed armor', () => click(out, 0, 1))
      await has('a trim', null, 'iron_chestplate', 'minecraft:trim')
      await closeChecked(ctx, 'a trim, close the table', { iron_chestplate: 1, redstone: 2 })
    }

    // The number keys, both ways, and closing with everything still in.
    if (!await start(UPGRADE)) return
    const before = await holdings(ctx)
    await step('number keys', () => UPGRADE.forEach((_item, n) => click(n, n, 2)))
    await shows('an upgrade by number keys', 'netherite_sword')
    await step('a number key takes the sword back', () => click(1, 5, 2))
    if (!await ctx.until(() => !screen.read(out), 1500)) ctx.problem('the result still shows without the sword')
    await has('a number key takes the sword back', 41, 'diamond_sword')
    await closeChecked(ctx, 'close with a template and an ingot in', before)

    // What does not belong there, and the pane that only fills the window up.
    if (!await start(['cobblestone', ...UPGRADE])) return
    const all = await holdings(ctx)
    await step('cobblestone for a template', () => { click(screen.at(36)); click(0) })
    await step('put the cobblestone back', () => { if (client.cursor()) click(screen.at(36)); else click(0) })
    if (out === 4) {
      for (const [how, args] of [['click', [3]], ['shift click', [3, 0, 1]], ['a number key on', [3, 8, 2]]]) await step(`${how} the pane`, () => click(...args))
      if (client.cursor()) ctx.problem(`the pane: the cursor holds ${describe(clientStack(protocol, client.cursor()))}`)
      if (!screen.read(3)) ctx.problem('the pane is gone')
    }
    await closeChecked(ctx, 'close after what does not belong', all)
    return { kind: screen.kind }
  }
}
