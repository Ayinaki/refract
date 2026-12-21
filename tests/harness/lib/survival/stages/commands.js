// The server's answers to commands the player types: common ones, mistakes, and one the player may
// not use. Before 1.13 the client has no texts for most of them.
import { component, languageOf, plainText, rawKeys } from '../text.js'

const RIGHT = [
  'give @s minecraft:stone 3', 'clear @s', 'time set day', 'time query gametime', 'weather rain', 'weather clear',
  'gamemode creative', 'gamemode survival', 'difficulty hard', 'difficulty', 'gamerule minecraft:keep_inventory true',
  'gamerule minecraft:keep_inventory', 'gamerule minecraft:keep_inventory false', 'effect give @s minecraft:speed 1', 'effect clear @s',
  'tp @s 8.5 -60 8.5', 'summon minecraft:husk 12 -60 12 {NoAI:1b,Silent:1b}', 'kill @e[type=minecraft:husk]', 'xp add @s 3 points',
  'spawnpoint', 'setblock 12 -60 12 minecraft:stone', 'setblock 12 -60 12 minecraft:air', 'list', 'seed', 'difficulty easy'
]
const WRONG = [
  'refract', 'give @s minecraft:refract', 'give @s', 'give Nobody minecraft:stone', 'clear @s', 'gamemode flying', 'tp @s 1 2',
  'effect give @s minecraft:speed 99999999', 'effect clear @s', 'kill @e[refract=1]', 'give @s minecraft:stone 99999999', 'time set 5x'
]

export default {
  name: 'commands',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const language = languageOf(protocol)
    const shown = []
    const type = async command => {
      const from = client.texts.length
      if (client.bot) client.bot.chat('/' + command)
      else client.send('chat_command', { command })
      if (!await ctx.until(() => client.texts.length > from, 3000)) return ctx.problem(`/${command}: no answer reached the client`)
      // A mistake is answered with two messages, the second one with the place of it.
      await ctx.idle(150)
      const texts = client.texts.slice(from)
      shown.push({ command, texts: texts.map(t => plainText(component(t.raw))), raw: texts.map(t => component(t.raw)) })
      for (const t of texts) {
        if (!plainText(component(t.raw)).trim()) ctx.problem(`/${command}: an empty answer`)
        for (const k of rawKeys(t.raw, protocol, language)) ctx.problem(`/${command}: shows the key ${k.key} (${k.path})`)
      }
    }
    // First, since the server counts commands and only an operator may type this many.
    await type('give @s minecraft:stone')
    await server.order(`op ${ctx.username}`)
    try {
      await ctx.idle(500)
      for (const command of [...RIGHT, ...WRONG]) await type(command)
    } finally {
      await server.ask(`deop ${ctx.username}`)
    }
    return { summary: `${shown.length} commands answered without a key`, shown }
  }
}
