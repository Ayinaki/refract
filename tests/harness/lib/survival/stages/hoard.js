// What somebody owns after years: a double chest of full shulker boxes, and as many in the inventory as fit.
// Such a window is one packet, and the server ends the connection of a client whose packet takes the
// translator more than 20 ms. So the client gets many boxes with less in them. What it hands back, by hand
// or as a creative player, still has to be the whole box.
import { at, spot } from '../context.js'
import { act, closeChecked, holdings, openScreen, shownMenu } from '../containers.js'
import { creativePut, stackText } from './creative.js'
import { collect } from './pickup.js'

const GEAR = ['sword', 'pickaxe', 'axe', 'shovel', 'helmet', 'chestplate', 'leggings', 'boots']
// The console cuts an answer off at about 215,000 characters, and one of them has the whole inventory in it.
const piece = (box, n) => `{id:"netherite_${GEAR[n % GEAR.length]}",count:1,components:{enchantments:{unbreaking:3,mending:1},${n < 8 ? `custom_name:'Old faithful ${n}',` : ''}damage:${1 + n},repair_cost:${box}}}`
const inside = box => Array.from({ length: 27 }, (_, n) => `{slot:${n},item:${piece(box, n)}}`).join(',')
const kept = box => `id:"red_shulker_box",count:1,components:{container:[${inside(box)}]}`

export default {
  name: 'hoard',
  timeoutMs: 180000,
  async run (ctx) {
    const { server, client } = ctx
    const [right, left] = [at(0, 0, 2), at(1, 0, 2)]
    const above = at(0, 1, 2)
    // The boxes are made here once and copied from here.
    const [store, more] = [at(-3, 0, 2), at(-3, 0, 3)]
    const places = [right, left, above, store, more]
    const chest = shownMenu(ctx.protocol, 'generic_9x3')
    const double = shownMenu(ctx.protocol, 'generic_9x6')
    // `count` slots of the open window from `first` on have to hold a box.
    const full = async (what, screen, first, count) => {
      const missing = () => Array.from({ length: count }, (_, n) => ctx.shownRaw(screen.read(first + n))).filter(b => b === 'nothing').length
      if (!await ctx.until(() => !missing(), 4000)) ctx.problem(`${what}: ${missing()} of ${count} boxes are not there`)
      return ctx.shownRaw(screen.read(first))
    }
    const open = async (what, kind) => {
      const screen = await openScreen(ctx, what, () => client.use(right), { kind })
      if (!screen) throw new Error(`${what} did not open`)
      return screen
    }
    const close = async () => { client.closeWindow(); await ctx.idle(150) }
    const fill = async (target, slot, count, from = store) => { for (let n = 0; n < count; n++) await server.order(`item replace ${target} ${slot}.${n} from block ${spot(from)} container.${n}`) }
    try {
      for (const [n, pos] of [store, more].entries()) {
        await ctx.put(pos, 'barrel')
        for (let box = 0; box < 27; box++) await server.order(`data modify block ${spot(pos)} Items append value {Slot:${box}b,${kept(n * 27 + box)}}`)
      }
      await ctx.put(left, 'chest[facing=south,type=left]')
      await ctx.put(right, 'chest[facing=south,type=right]')
      await fill(`block ${spot(right)}`, 'container', 27)
      await fill(`block ${spot(left)}`, 'container', 27)
      // Others than in the chest: before 1.11 a game piles equal ones, as the chests it shows them as.
      await fill(`entity ${ctx.username}`, 'inventory', 27, more)
      ctx.touched.clear()

      let screen
      for (let time = 1; time <= 5; time++) {
        screen = await open(`the double chest, time ${time}`, double)
        await full(`the double chest, time ${time}`, screen, 0, 81)
        if (time < 5) await close()
      }
      const box = ctx.shownRaw(screen.read(0))
      const blocks = [right, left]
      const parts = blocks.map(pos => ({ pos, slots: 27 }))
      const before = await holdings(ctx, blocks)
      const step = (does, slot, button, mode) => act(ctx, `the double chest, ${does}`, screen, parts, () => client.clickAs(slot, button, mode, screen))
      await step('take a box', 0, 0, 0)
      await step('put it in the hotbar', screen.at(37), 0, 0)
      await step('shift another out', 1, 0, 1)
      await step('a number key', 2, 3, 2)
      await step('and back', 2, 3, 2)
      await closeChecked(ctx, 'the double chest', before, blocks)

      const boxed = pos => server.blockData(pos, 'Items[0].components')
      const had = JSON.stringify(await boxed(store))
      const moved = JSON.stringify((await server.inventory())[37]?.components)
      if (moved !== had) ctx.problem('the box in the hotbar has other things in it than it had in the chest')

      await server.order(`gamemode creative ${server.username}`)
      if (!await ctx.until(() => client.gameMode() === 'creative')) ctx.problem('the client never heard that it is in creative mode')
      const was = stackText((await server.inventory())[20])
      for (const [from, to] of [[20, 40], [40, 20]]) {
        const raw = client.slots()[from]
        creativePut(ctx, from, null)
        creativePut(ctx, to, raw)
        let own
        if (!await ctx.until(async () => { own = await server.inventory(); return stackText(own[to]) === was && !own[from] })) {
          ctx.problem(`moved to slot ${to} in creative mode, a box is ${stackText(own[to]).slice(0, 600)}, and was ${was.slice(0, 600)}`)
        }
      }
      await server.order(`gamemode survival ${server.username}`)
      await ctx.until(() => client.gameMode() === 'survival')

      await server.setBlock(left, 'air')
      await ctx.put(right, 'ender_chest[facing=south]')
      await fill(`entity ${ctx.username}`, 'enderchest', 27)
      await full('the ender chest', await open('the ender chest', chest), 0, 27)
      await close()

      await server.setBlock(right, 'air')
      await ctx.put(right, `red_shulker_box[facing=up]{Items:[${Array.from({ length: 27 }, (_, n) => `{Slot:${n}b,${piece(99, n).slice(1)}`).join(',')}]}`)
      await full('a box with boxes in the inventory', await open('a box with boxes in the inventory', shownMenu(ctx.protocol, 'shulker_box')), 0, 27 + 27)
      await close()

      await server.setBlock(right, 'air')
      await ctx.put(right, 'chest[facing=south]')
      screen = await open('a chest under a hopper', chest)
      await server.setBlock(above, 'hopper[facing=down]')
      await fill(`block ${spot(above)}`, 'container', 5)
      await full('a chest under a hopper', screen, 0, 5)
      await close()

      await server.order(`clear ${ctx.username}`)
      await server.order(`summon item ${spot(at(3, 0, 0))} {PickupDelay:20,Item:{${kept(7)}}}`)
      await ctx.until(() => client.items().length, 1500)
      await collect(ctx, 'red_shulker_box')
      const found = (await server.inventory()).findIndex(Boolean)
      if (found < 0 || ctx.shownRaw(client.slots()[found]) === 'nothing') ctx.problem('the box that lay on the ground is not in the inventory')
      return { summary: `81 of ${box}` }
    } finally {
      // A player the server threw out can't be cleaned up after, and that is not what went wrong.
      const tidy = [`gamemode survival ${server.username}`, `clear ${ctx.username}`, ...Array.from({ length: 27 }, (_, n) => `item replace entity ${ctx.username} enderchest.${n} with air`)]
      for (const command of tidy) await server.ask(command)
      for (const pos of places) await server.setBlock(pos, 'air').catch(() => {})
      await server.ask('kill @e[type=item]')
    }
  }
}
