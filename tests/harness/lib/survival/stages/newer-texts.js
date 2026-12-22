import { component, plainText } from '../text.js'

// Texts with something in them that came after 1.20.4. A game that can't read one part of a text refuses it all and
// closes the connection. The bots check every text they are sent as strictly (`strict-text.js`), so here they are sent.
const SPEAR = { id: 'minecraft:netherite_spear', components: { 'minecraft:custom_name': 'Pointy', 'minecraft:enchantments': { 'minecraft:lunge': 2 } } }
const MACE = { id: 'minecraft:mace', components: { 'minecraft:enchantments': { 'minecraft:wind_burst': 1, 'minecraft:mending': 1 }, 'minecraft:trim': { material: 'minecraft:resin', pattern: 'minecraft:bolt' } } }
const TOLD = [
  ['a spear', { text: 'told spear', hover_event: { action: 'show_item', ...SPEAR } }],
  ['a mace', { text: 'told mace', hover_event: { action: 'show_item', ...MACE } }],
  ['a button for a dialog', { text: 'told dialog', click_event: { action: 'show_dialog', dialog: 'minecraft:server_links' } }],
  ['a button of a plugin', { text: 'told custom', click_event: { action: 'custom', id: 'my:own' } }],
  ['a picture', { text: 'told picture ', extra: [{ object: 'atlas', atlas: 'minecraft:items', sprite: 'item/porkchop', fallback: 'pork' }] }],
  ['a head', { text: 'told head ', extra: [{ object: 'player', player: { name: 'Steve' } }] }],
  ['a key', { text: 'told key ', extra: [{ keybind: 'key.quickActions' }] }]
]
const KILLERS = [['bogged', 'bow'], ['parched', 'bow'], ['breeze', null], ['creaking', null]]
// Nothing hurts a player for 60 ticks after a respawn.
const SAFE_MS = 3300

export default {
  name: 'newer-texts',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client } = ctx
    const seen = []
    const arrives = async (what, words, command) => {
      const from = client.texts.length
      await server.order(command)
      const found = () => client.texts.slice(from).map(t => component(t.raw)).find(c => JSON.stringify(c).includes(words))
      if (!await ctx.until(() => found() !== undefined, 3000)) return ctx.problem(`${what}: no text with "${words}" reached the client`)
      seen.push(`${what}: ${plainText(found())}`)
    }
    for (const [what, text] of TOLD) await arrives(what, text.text.trim(), `tellraw ${ctx.username} ${JSON.stringify(text)}`)
    await arrives('a title', 'told title', `title ${ctx.username} title ${JSON.stringify({ ...TOLD[0][1], text: 'told title' })}`)
    // On a sign, in a menu and as a name: only their being read is of interest.
    const text = JSON.stringify({ ...TOLD[1][1], extra: [TOLD[0][1], TOLD[2][1], TOLD[4][1]] })
    await server.order(`setblock 10 -60 10 minecraft:oak_sign{front_text:{messages:[${Array(4).fill(text).join(',')}]}}`)
    await server.order(`summon minecraft:cow 10 -60 12 {NoAI:1b,Silent:1b,Tags:["refract"],CustomName:${text}}`)
    await server.order(`item replace entity ${ctx.username} hotbar.3 with minecraft:stone[custom_name=${text},lore=[${text}]]`)
    await server.order(`dialog show ${ctx.username} {type:"minecraft:notice",title:${text},body:[{type:"minecraft:item",item:${JSON.stringify(SPEAR)}},{type:"minecraft:plain_message",contents:${text}}]}`)
    await server.order(`dialog clear ${ctx.username}`)
    await ctx.idle(500)

    for (const [mob, hand] of KILLERS) {
      const weapon = hand ? `,equipment:{mainhand:${JSON.stringify(mob === 'parched' ? SPEAR : { id: `minecraft:${hand}`, components: { 'minecraft:custom_name': 'Old Faithful' } })}}` : ''
      await server.order(`summon minecraft:${mob} 12 -60 12 {NoAI:1b,Silent:1b,Tags:["refract","${mob}"]${weapon}}`)
      await arrives(`killed by a ${mob}`, ctx.username, `damage ${ctx.username} 1000 minecraft:mob_attack by @e[tag=${mob},limit=1]`)
      if (!await ctx.until(() => !client.dead(), 5000)) ctx.problem(`killed by a ${mob}: still dead 5 s after the respawn request`)
      await ctx.idle(SAFE_MS)
    }
    await server.order('kill @e[tag=refract]')
    return { summary: `${seen.length} texts with something new in them arrived`, seen }
  }
}
