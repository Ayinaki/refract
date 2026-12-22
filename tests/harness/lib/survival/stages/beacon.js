import minecraftData from 'minecraft-data'
import { at } from '../context.js'
import { act, openScreen } from '../containers.js'
import { payload } from '../menu.js'
import { clientLibrary } from '../../versions.js'

export default {
  name: 'beacon',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const pos = at(0, 0, 3)
    const [a, b] = [at(-1, -1, 2), at(1, -1, 4)]
    await server.order(`fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} minecraft:iron_block`)
    await ctx.put(pos, 'beacon')
    await ctx.give(36, 'iron_ingot', 2)
    if (!await ctx.until(async () => await server.blockData(pos, 'Levels') === 1, 8000)) return ctx.problem('the server\'s beacon never found its pyramid')
    let screen = await openScreen(ctx, 'beacon', () => client.use(pos), { kind: 'beacon' })
    if (!screen) return
    if (screen.props.get(0) !== 1) ctx.problem(`the window shows ${screen.props.get(0)} pyramid levels, not 1`)
    await act(ctx, 'pay with iron', screen, [], () => { client.clickAs(screen.at(36), 0, 0, screen); client.clickAs(0, 1, 0, screen); client.clickAs(screen.at(36), 0, 0, screen) }, { exact: false })
    const speed = protocol > 775 ? 0 : minecraftData(clientLibrary(protocol).version).effectsByName.Speed.id
    // No second effect: 0 up to 1.16.1, -1 up to 1.18.2, then left out.
    if (protocol < 393) client.write('custom_payload', { channel: 'MC|Beacon', data: payload.ints(speed, 0) })
    else if (protocol < 759) client.write('set_beacon_effect', { primary_effect: speed, secondary_effect: protocol >= 751 ? -1 : 0 })
    else client.write('set_beacon_effect', { primary_effect: speed, secondary_effect: undefined })
    // The client closes the window itself after the button.
    client.closeWindow()
    const effect = await ctx.until(() => server.blockData(pos, 'primary_effect'), 2000)
    if (effect !== 'minecraft:speed') ctx.problem(`the server's beacon gives ${effect}, not speed`)
    if (await server.count('iron_ingot') !== 1) ctx.problem(`the player has ${await server.count('iron_ingot')} iron after paying one of two`)
    await ctx.compare(300)
    screen = await openScreen(ctx, 'beacon again', () => client.use(pos), { kind: 'beacon' })
    // From 1.20.2, where the IDs start at 0, the window has the ID and one, so 0 is still none.
    const want = protocol >= 764 ? speed + 1 : speed
    if (screen && screen.props.get(1) !== want) ctx.problem(`the window shows effect ${screen.props.get(1)}, not speed (${want})`)
    client.closeWindow()
    return { props: screen && Object.fromEntries(screen.props) }
  }
}
