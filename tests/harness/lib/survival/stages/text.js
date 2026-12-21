import { languageOf, plainText, component, rawKeys } from '../text.js'

// Ways to die whose messages came after 1.8. `by` is dealt by the mob itself; with `after` the mob
// hits the player first, and the message then names it as the one they were getting away from.
const DEATHS = [['stalagmite'], ['generic_kill'], ['fall', 'after'], ['freeze', 'after'], ['sonic_boom', 'by'], ['mace_smash', 'by']]
// Nothing hurts a player for 60 ticks after a respawn.
const SAFE_MS = 3300

export default {
  name: 'text',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client } = ctx
    const language = languageOf(ctx.protocol)
    if (!language) ctx.advise('no language file for this version: only keys sent as plain text can be found')
    const shown = []
    const keys = new Set()
    const trigger = async (what, commands) => {
      const from = client.texts.length
      for (const c of commands) await server.order(c)
      const mentions = () => client.texts.slice(from).some(t => JSON.stringify(component(t.raw)).includes(ctx.username))
      if (!await ctx.until(mentions, 3000)) ctx.problem(`${what}: no message with the player's name reached the client`)
      await ctx.idle(500)
      for (const t of client.texts.slice(from)) {
        shown.push({ what, packet: t.packet, text: plainText(component(t.raw)), raw: component(t.raw) })
        for (const k of rawKeys(t.raw, ctx.protocol, language)) {
          keys.add(k.key)
          ctx.problem(`${what}: ${t.packet} shows the key ${k.key} ${k.as === 'text' ? 'as plain text' : 'its language file lacks'} (${k.path})`)
        }
      }
    }
    await server.ask(`advancement revoke ${ctx.username} everything`)
    await trigger('advancement', [`advancement grant ${ctx.username} only minecraft:story/mine_stone`])
    await trigger('death by a mob', [
      'summon minecraft:zombie 12 -60 12 {NoAI:1b,Silent:1b,Tags:["refract"]}',
      `damage ${ctx.username} 1000 minecraft:mob_attack by @e[tag=refract,limit=1]`
    ])
    const revive = async () => {
      if (!await ctx.until(() => !client.dead(), 5000)) ctx.problem('the client is still dead 5 s after the respawn request')
    }
    await revive()
    // A husk, since a zombie burns up before the last of them.
    await server.order('summon minecraft:husk 12 -60 12 {NoAI:1b,Silent:1b,Tags:["refract2"]}')
    const husk = '@e[tag=refract2,limit=1]'
    for (const [type, mob] of DEATHS) {
      await ctx.idle(SAFE_MS)
      const hit = `damage ${ctx.username} 1000 minecraft:${type}`
      await trigger(`death by ${type}${mob ? ` ${mob} a mob` : ''}`, mob === 'after'
        ? [`damage ${ctx.username} 1 minecraft:mob_attack by ${husk}`, hit]
        : [mob ? `${hit} by ${husk}` : hit])
      await revive()
    }
    await ctx.idle(1000)
    return { summary: keys.size ? `keys shown: ${[...keys].join(', ')}` : `no keys in ${shown.length} messages`, keys: [...keys], shown }
  }
}
