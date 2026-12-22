import minecraftData from 'minecraft-data'
import { at } from '../context.js'
import { act, openScreen } from '../containers.js'
import { payload } from '../menu.js'
import { clientLibrary } from '../../versions.js'

// A beacon on one level of iron gives speed. On four it gives a second effect too: regeneration, or the
// first one stronger, which the window sends as the same effect twice.
const PAYMENTS = [
  { levels: 1, primary: 'speed' },
  { levels: 4, primary: 'speed', secondary: 'regeneration' },
  { levels: 4, primary: 'speed', secondary: 'speed' }
]

export default {
  name: 'beacon',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const pos = at(0, 0, 3)
    const fill = async (level, block) => {
      const [a, b] = [at(-level, -level, 3 - level), at(level, -level, 3 + level)]
      await server.order(`fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} minecraft:${block}`)
    }
    // From 1.20.2 the IDs start at 0, and the window has the ID and one, so 0 is still none.
    const id = name => {
      if (!name) return 0
      const newest = { speed: 0, regeneration: 9 }
      return protocol > 775 ? newest[name] : minecraftData(clientLibrary(protocol).version).effectsByName[name === 'speed' ? 'Speed' : 'Regeneration'].id
    }
    const shown = name => name && protocol >= 764 ? id(name) + 1 : id(name)
    const seen = {}
    try {
      await ctx.put(pos, 'beacon')
      for (const { levels, primary, secondary } of PAYMENTS) {
        const what = `beacon of ${levels} for ${primary}${secondary ? ` and ${secondary}` : ''}`
        for (let n = 1; n <= levels; n++) await fill(n, 'iron_block')
        await server.order(`clear ${ctx.username}`)
        await ctx.give(36, 'iron_ingot', 2)
        if (!await ctx.until(async () => await server.blockData(pos, 'Levels') === levels, 8000)) return ctx.problem(`the server's beacon never found its pyramid of ${levels}`)
        let screen = await openScreen(ctx, what, () => client.use(pos), { kind: 'beacon' })
        if (!screen) return
        if (screen.props.get(0) !== levels) ctx.problem(`${what}: the window shows ${screen.props.get(0)} pyramid levels`)
        await act(ctx, `${what}, pay with iron`, screen, [], () => { client.clickAs(screen.at(36), 0, 0, screen); client.clickAs(0, 1, 0, screen); client.clickAs(screen.at(36), 0, 0, screen) }, { exact: false })
        // No second effect: 0 up to 1.16.1, -1 up to 1.18.2, then left out.
        const second = secondary ? id(secondary) : protocol >= 759 ? undefined : protocol >= 751 ? -1 : 0
        if (protocol < 393) client.write('custom_payload', { channel: 'MC|Beacon', data: payload.ints(id(primary), second) })
        else client.write('set_beacon_effect', { primary_effect: id(primary), secondary_effect: second })
        // The client closes the window itself after the button.
        client.closeWindow()
        const has = async path => /^minecraft:(.*)$/.exec(await server.blockData(pos, path))?.[1]
        await ctx.until(async () => await has('primary_effect') === primary && await has('secondary_effect') === secondary, 2000)
        const gives = [await has('primary_effect'), await has('secondary_effect')]
        if (gives[0] !== primary || gives[1] !== secondary) ctx.problem(`${what}: the server's beacon gives ${gives.join(' and ')}`)
        if (await server.count('iron_ingot') !== 1) ctx.problem(`${what}: the player has ${await server.count('iron_ingot')} iron after paying one of two`)
        await ctx.compare(300)
        screen = await openScreen(ctx, `${what}, again`, () => client.use(pos), { kind: 'beacon' })
        if (screen) {
          const props = [screen.props.get(1), Math.max(0, screen.props.get(2) ?? 0)]
          const want = [shown(primary), shown(secondary)]
          if (props.join() !== want.join()) ctx.problem(`${what}: the window shows the effects ${props.join(' and ')}, not ${want.join(' and ')}`)
          seen[what] = Object.fromEntries(screen.props)
        }
        client.closeWindow()
        await ctx.idle(200)
      }
    } finally {
      // The ground under the arena as it was: only its top layer is put back between stages.
      await fill(4, 'bedrock')
      await fill(3, 'dirt')
      await fill(2, 'dirt')
    }
    return { seen }
  }
}
