import { at } from '../context.js'
import { act, closeChecked, holdings, openBlock } from '../containers.js'
import { clientStack, written } from '../items.js'
import { payload } from '../menu.js'

/** Types a name into an anvil as this version's client does. */
function rename (client, name) {
  if (client.protocol >= 393) client.write('name_item', { name })
  else client.write('custom_payload', { channel: 'MC|ItemName', data: payload.string(name) })
}

export default {
  name: 'anvil',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    await server.order(`experience set ${ctx.username} 30 levels`)
    const level = () => server.data('XpLevel')
    await ctx.give(36, 'iron_sword')
    await ctx.give(37, 'iron_pickaxe[damage=200]')
    await ctx.give(38, 'iron_ingot', 3)
    const screen = await openBlock(ctx, at(0, 0, 2), 'anvil[facing=south]', 'anvil')
    if (!screen) return
    // Using it may chip it, which makes another block of it.
    ctx.touched.clear()
    const click = (slot, button = 0, mode = 0) => client.clickAs(slot, button, mode, screen)
    const step = (does, fn) => act(ctx, does, screen, [], fn, { exact: false })
    const cost = async (what, want) => {
      if (!await ctx.until(() => screen.props.get(0) === want, 1500)) ctx.problem(`${what}: the window asks ${screen.props.get(0)} levels, not ${want}`)
    }
    const shown = () => clientStack(ctx.protocol, screen.read(2))

    await step('put in the sword', () => { click(screen.at(36)); click(0) })
    rename(client, 'Blade')
    await cost('renaming', 1)
    if (!await ctx.until(() => shown()?.customName === 'Blade', 1500)) ctx.problem(`renaming: the result shows ${JSON.stringify(shown())}`)
    await step('take the renamed sword', () => { click(2); click(screen.at(20)) })
    const sword = (await server.inventory())[20]
    if (sword?.components['minecraft:custom_name'] !== 'Blade') ctx.problem(`renaming: the server has ${JSON.stringify(sword)}`)
    if (await level() !== 29) ctx.problem(`renaming: the player has ${await level()} levels, not 29`)

    // A client sends the name in its text field, or none for an unnamed item, as the first slot changes.
    await step('put in the pickaxe and iron', () => { click(screen.at(37)); click(0); rename(client, ''); click(screen.at(38)); click(1) })
    const mended = await ctx.until(() => shown()?.damage < 200 && shown(), 1500)
    if (!mended) ctx.problem(`mending: the result shows ${JSON.stringify(shown())}`)
    await cost('mending', 3)
    await step('shift click the mended pickaxe', () => click(2, 0, 1))
    if (await level() !== 26) ctx.problem(`mending: the player has ${await level()} levels, not 26`)

    // The text field starts with the name as the client has it, colors and all. That must not count as another name.
    await ctx.give(39, 'iron_axe[custom_name={text:"Timber",color:"red",bold:true}]')
    const colored = client.slots()[39]
    const field = client.protocol >= 393 ? 'Timber' : written(ctx.protocol, colored).name
    await step('put in an axe with a colored name', () => { click(screen.at(39)); click(0); rename(client, field) })
    await ctx.idle(500)
    if (shown()) ctx.problem(`an axe with a colored name: the client typed ${JSON.stringify(field)}, and is offered ${JSON.stringify(shown())}`)
    await step('take the axe out', () => { click(0); click(screen.at(39)) })

    // What still lies in the window comes back.
    await step('put the sword in again', () => { click(screen.at(20)); click(0) })
    const before = { ...await holdings(ctx), iron_sword: 1 }
    await closeChecked(ctx, 'close with the sword inside', Object.fromEntries(Object.entries(before).sort()))
    return { sword, mended }
  }
}
