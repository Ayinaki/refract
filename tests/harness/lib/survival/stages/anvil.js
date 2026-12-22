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

    // An item the client is shown as another one, under a name Refract gave it. The game puts that name in the
    // text field and sends it, and it has to count as no new name.
    const [newer, called] = ctx.protocol < 766 ? ['mace', 'Mace'] : ctx.protocol < 773 ? ['copper_sword', 'Copper Sword'] : ['iron_sword', 'Iron Sword']
    await ctx.give(39, `${newer}[enchantments={unbreaking:3},damage=4]`)
    const typed = () => { const name = clientStack(ctx.protocol, screen.read(0))?.customName; return name ? `${ctx.protocol < 393 && name === called ? '§r' : ''}${name}` : '' }
    const kept = async (what, slot, name) => {
      const c = (await server.inventory())[slot]
      if (c?.name !== newer || c.components['minecraft:custom_name'] !== name || c.components['minecraft:damage'] !== 4 || c.components['minecraft:enchantments']?.['minecraft:unbreaking'] !== 3) ctx.problem(`${what}: the server has ${JSON.stringify(c)}`)
    }
    await step(`put in the ${newer}`, () => { click(screen.at(39)); click(0); rename(client, typed()) })
    await ctx.idle(400)
    const sent = typed()
    // The server still has the axe's name until it hears this one, and may offer that for a moment.
    if (!await ctx.until(() => !shown(), 1500)) ctx.problem(`the ${newer} with its own name (${JSON.stringify(sent)}) makes ${JSON.stringify(shown())}`)
    rename(client, 'Thumper')
    if (!await ctx.until(() => shown()?.customName === 'Thumper', 1500)) ctx.problem(`renaming the ${newer}: the result shows ${JSON.stringify(shown())}`)
    await cost(`renaming the ${newer}`, 1)
    await step(`take the renamed ${newer}`, () => { click(2); click(screen.at(21)) })
    await kept(`renaming the ${newer}`, 21, 'Thumper')
    await step(`put in the renamed ${newer}`, () => { click(screen.at(21)); click(0); rename(client, typed()) })
    rename(client, '')
    if (!await ctx.until(() => shown() && shown().customName !== 'Thumper', 1500)) ctx.problem(`taking the name off the ${newer}: the result shows ${JSON.stringify(shown())}`)
    await step(`take the ${newer} without a name`, () => { click(2); click(screen.at(21)) })
    await kept(`taking the name off the ${newer}`, 21, undefined)
    const named = clientStack(ctx.protocol, screen.read(screen.at(21)))
    if ((named?.customName ?? named?.itemName ?? called) !== called) ctx.problem(`the ${newer} without a name is called ${JSON.stringify(named)}`)
    if (await level() !== 24) ctx.problem(`the ${newer}: the player has ${await level()} levels, not 24`)

    // What still lies in the window comes back.
    await step('put the sword in again', () => { click(screen.at(20)); click(0) })
    const before = await holdings(ctx)
    before.iron_sword = (before.iron_sword ?? 0) + 1
    await closeChecked(ctx, 'close with the sword inside', Object.fromEntries(Object.entries(before).sort()))
    return { sword, mended, newer: { name: newer, sent, shown: ctx.shownRaw(client.slots()[21]) } }
  }
}
