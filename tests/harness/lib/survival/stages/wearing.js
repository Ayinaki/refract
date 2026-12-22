import { listen as hear } from '../entities.js'
import { clientStack } from '../items.js'
import { act } from '../containers.js'
import { watcher } from '../player.js'

// What a player can wear that some client lacks, by the slot of the player's window: the helmet is 5.
const SETS = [
  ['copper_helmet', 'copper_chestplate', 'copper_leggings', 'copper_boots'],
  ['netherite_helmet', 'netherite_chestplate', 'netherite_leggings', 'netherite_boots'],
  ['turtle_helmet', 'elytra', 'diamond_leggings[trim={pattern:"minecraft:bolt",material:"minecraft:resin"}]', 'leather_boots[dyed_color=1908001]']
]
// Only put on by clicks, not with the use button.
const HEADS = ['piglin_head', 'carved_pumpkin', 'player_head']

// The server's slot for each of the player's window's, as `entity_equipment` numbers them: 1.8 has no off hand.
const EQUIPMENT = { 5: 5, 6: 4, 7: 3, 8: 2, 45: 1 }
const equipment = (slot, protocol) => EQUIPMENT[slot] - (protocol < 107 ? 1 : 0)

const bare = item => item.replace(/\[.*/s, '')

// Armor and what else is worn: put on with the use button, by hand and with a shift click, changed for other
// armor, and what another player sees of it.
export default {
  name: 'wearing',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const { mine } = client
    const eye = await watcher(ctx)
    const heard = hear(eye.client)
    const seen = {}
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, mine)
    const step = (does, fn) => act(ctx, does, mine, [], fn, { exact: false })

    /** The other player's client has the server's stack on the player, and no more. */
    const looks = async (what, slot) => {
      const want = (await server.inventory())[slot]
      const last = () => heard.packets.filter(p => p.name === 'entity_equipment' && p.data.entityId === client.selfId())
        .flatMap(p => p.data.equipments ?? [p.data]).filter(e => e.slot === equipment(slot, protocol)).at(-1)?.item
      const name = raw => clientStack(protocol, raw)?.name ?? null
      if (!await ctx.until(() => (name(last()) === null) === (want === null), 1000)) {
        ctx.problem(`${what}: the server has ${want?.name ?? 'nothing'} in slot ${slot}, and others see ${name(last()) ?? 'nothing'}`)
      } else if (want) {
        ctx.check(`${what}, as others see it`, want, last())
        seen[bare(want.name)] = name(last())
      }
    }
    const wears = async (what, slot, item) => {
      const on = () => server.inventory().then(all => all[slot]?.name === bare(item))
      if (!await ctx.until(on, 1000)) ctx.problem(`${what}: the server has ${(await server.inventory())[slot]?.name ?? 'nothing'} in slot ${slot}, not ${bare(item)}`)
      await looks(what, slot)
    }

    try {
      for (const set of SETS) {
        for (const [n, item] of set.entries()) await ctx.give(36 + n, item)
        for (const [n, item] of set.entries()) {
          await client.select(n)
          await ctx.idle(100)
          client.useItem()
          await wears(`using ${bare(item)}`, 5 + n, item)
        }
        await ctx.compare(300)
        await step(`shift click ${bare(set[0])} and the rest off`, () => { for (let n = 0; n < 4; n++) click(5 + n, 0, 1) })
        for (let n = 0; n < 4; n++) await looks('taken off', 5 + n)
        await server.order(`clear ${ctx.username}`)
        await ctx.idle(200)
      }

      // One on top of another: from 1.19.4 on the client changes them itself, and before that it does nothing.
      await server.order(`item replace entity ${ctx.username} armor.head with minecraft:iron_helmet`)
      if (!await ctx.until(() => ctx.shown(5)?.name === 'iron_helmet', 2000)) ctx.problem('an iron helmet the server put on never reached the client')
      await ctx.give(36, 'copper_helmet')
      await client.select(0)
      await ctx.idle(100)
      client.useItem()
      await wears('using a copper helmet with an iron one on', 5, 'copper_helmet')
      if ((await server.inventory())[36]?.name !== 'iron_helmet') ctx.problem('the iron helmet did not come back to the hand')
      await ctx.compare(300)
      await server.order(`clear ${ctx.username}`)

      for (const item of HEADS) {
        await ctx.give(20, item)
        await step(`${item} into the helmet's slot`, () => { click(20); click(5) })
        await wears(`${item} put on by hand`, 5, item)
        await server.order(`clear ${ctx.username}`)
        await ctx.idle(200)
      }

      await ctx.give(21, 'copper_chestplate')
      await step('shift click a copper chestplate on', () => click(21, 0, 1))
      await wears('a copper chestplate put on with a shift click', 6, 'copper_chestplate')
      if (protocol >= 107) {
        await ctx.give(22, 'shield')
        await step('a shield into the off hand', () => { click(22); click(45) })
        await wears('a shield put in the off hand', 45, 'shield')
      }
    } finally {
      heard.stop()
      eye.quit()
    }
    return { seen }
  }
}
