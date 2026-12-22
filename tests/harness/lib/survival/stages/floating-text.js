// Text that floats in the world. From 1.19.4 on the client has text displays. An older one sees an armor
// stand for each line, invisible and without a size, whose name is the line.
import { HOME } from '../context.js'
import { listen } from '../entities.js'
import { nameOf } from './mob-names.js'

/** How far the middle of a name is above the feet of a marker, and the middle of a display's last line above the display. */
const NAME = 0.4
const LETTERS = 0.15
const SPACING = 0.25
const NEAR = 0.05

/** The words of a name: a component as JSON or NBT, or a plain string with `§` codes. */
export function words (name) {
  if (name === null || name === undefined) return ''
  if (typeof name === 'string') {
    try { name = JSON.parse(name) } catch { return name.replace(/§./g, '') }
    if (typeof name === 'string') return name
  }
  if (Array.isArray(name)) return name.map(words).join('')
  const value = v => v && typeof v === 'object' && 'type' in v && 'value' in v ? value(v.value) : v
  const m = value(name)
  return typeof m === 'object' ? (value(m.text ?? m['']) ?? '') + (value(m.extra) ?? []).map(e => words(value(e))).join('') : String(m)
}

export default {
  name: 'floating-text',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const heard = listen(client)
    const [x, y, z] = [HOME.x + 0.5, -57, HOME.z + 3.5]
    const mine = '@e[type=text_display,limit=1]'
    /** The data spells the stand `ArmorStand`, `armorstand` or `armor_stand`.
     *  The lines the client shows near `x z`, from the top, with how high the middle of each is. */
    const shown = () => Object.values(client.bot.entities)
      .filter(e => /^armor_?stand$/i.test(e.name) && Math.hypot(e.position.x - x, e.position.z - z) < 1.5)
      .map(e => ({ text: words(nameOf(client, e.id).name), always: nameOf(client, e.id).always, hidden: Boolean(e.metadata?.[0] & 0x20), at: e.position.y - client.lift + NAME }))
      .sort((a, b) => b.at - a.at)
    const expect = async (what, lines, bottom) => {
      const right = () => {
        const now = shown()
        return now.length === lines.length && now.every((l, i) => l.text === lines[i] && l.always && l.hidden &&
          (bottom === null || Math.abs(l.at - (bottom + LETTERS + (lines.length - 1 - i) * SPACING)) < NEAR))
      }
      if (!await ctx.until(right, 1500)) {
        ctx.problem(`${what}: the client shows ${JSON.stringify(shown())}, and should show ${JSON.stringify(lines)}${bottom === null ? '' : ` with the last line ${LETTERS} above ${bottom}`}`,
          ctx.packets(/entity|passengers/))
      }
    }
    try {
      const start = Date.now()
      await server.order(`summon text_display ${x} ${y} ${z} {text:{text:"Shop\\n",color:"gold",extra:[{text:"Open all day",color:"white"}]},billboard:"center"}`)
      if (protocol >= 762) {
        const here = () => heard.since(start, /^spawn_entity$/).some(p => Math.hypot(p.data.x - x, p.data.z - z) < 0.1)
        if (!await ctx.until(here, 1500)) ctx.problem('the text display never reached the client')
        return { shown: 'itself' }
      }
      await expect('two lines', ['Shop', 'Open all day'], y)
      await server.order(`data merge entity ${mine} {text:"Closed"}`)
      await expect('new text of one line', ['Closed'], y)
      // 200 pixels are 33 letters. `b` and `c` with the space between are 190.
      await server.order(`data merge entity ${mine} {text:"${'a'.repeat(30)} ${'b'.repeat(30)} c"}`)
      await expect('a text that is too wide', ['a'.repeat(30), `${'b'.repeat(30)} c`], y)
      await server.order(`data merge entity ${mine} {text:"up\\nhere"}`)
      await server.order(`tp ${mine} ${x} ${y + 1} ${z}`)
      await expect('moved up by one', ['up', 'here'], y + 1)
      await server.order(`data merge entity ${mine} {transformation:{translation:[0f,1f,0f],scale:[2f,2f,2f],left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f]}}`)
      // At twice the size the middle of two lines, 0.275 up, is 0.55 up.
      await expect('moved and made larger by its transformation', ['up', 'here'], y + 2.275)
      await server.order(`summon armor_stand ${x + 1} ${y} ${z} {Marker:1b,NoGravity:1b,Tags:["seat"],CustomName:"Seat",CustomNameVisible:1b,Invisible:1b}`)
      await server.order(`ride ${mine} mount @e[tag=seat,limit=1]`)
      if (!await ctx.until(() => shown().filter(l => l.text === 'up here').length === 1 && shown().length === 2, 1500)) {
        ctx.problem(`riding: the client shows ${JSON.stringify(shown().map(l => l.text))}, and should show the text as one line`)
      }
      await server.order(`kill ${mine}`)
      await server.order('kill @e[tag=seat]')
      await expect('removed', [], null)
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
    }
  }
}
