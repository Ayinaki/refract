// A sign as a player makes one: put down, written on, written again after a click, dyed and waxed. The game opens its editor when the
// server says so, and sends the four lines when the player is done.
import { at, spot } from '../context.js'
import { listen } from '../entities.js'
import { parseSnbt } from '../snbt.js'

const FIRST = ['Fresh bread', '3 for 1', '', 'æøå "so" & \\o/']
const THEN = ['Sold out', '', 'come back', 'on Monday']

export default {
  name: 'writing-signs',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol, username } = ctx
    const heard = listen(client)
    const write = (name, fields) => client.wire ? client.wire.write(name, fields) : client.send(name, fields)
    const own = p => client.toClient ? client.toClient(p) : p
    const same = (a, b) => a && b && Number(a.x) === Number(b.x) && Number(a.y) === Number(b.y) && Number(a.z) === Number(b.z)
    const lines = () => ctx.packets(/sign|block_place|tile_entity|block_change/)
    const sides = type => JSON.stringify(type ?? '')
    const form = sides((client.wire ? client.bot.registry.protocol.play : client.version.protocolJson.play)?.toServer.types.packet_update_sign)

    /** What the server has written on the front of `p`. */
    const written = async p => {
      const hit = (await server.ask(`data get block ${spot(p)} front_text`)).map(l => /has the following block data: (.*)$/.exec(l)).find(Boolean)
      return hit ? parseSnbt(hit[1]) : null
    }
    const text = m => typeof m === 'string' ? m : m?.text ?? JSON.stringify(m)
    /** Waits for the editor at `p` and leaves `said` there, as that version's own screen does. */
    const fill = async (what, p, from, said) => {
      if (!await ctx.until(() => heard.since(from, /^open_sign_entity$/).some(({ data }) => same(data.location, own(p))), 2500)) return ctx.problem(`${what}: the client's editor never opens`, lines())
      const put = Object.fromEntries(said.map((s, i) => [`text${i + 1}`, protocol < 107 ? JSON.stringify(s) : s]))
      write('update_sign', { location: own(p), ...form.includes('isFrontText') && { isFrontText: true }, ...form.includes('"slot"') && { slot: 'front' }, ...form.includes('"lines"') ? { lines: said } : put })
      let has
      if (!await ctx.until(async () => JSON.stringify((has = await written(p))?.messages?.map(text)) === JSON.stringify(said), 2000)) ctx.problem(`${what}: the server has ${JSON.stringify(has)}`, lines())
      // It comes back to who wrote it, or their sign would stay as it was.
      if (!await ctx.until(() => heard.since(from, /^(tile_entity_data|update_sign|block_change|map_chunk)$/).some(({ data }) => JSON.stringify(data, (_, v) => typeof v === 'bigint' ? `${v}` : v).includes(said[0])), 2000)) ctx.problem(`${what}: the client isn't told what the sign says`, lines())
    }

    const places = []
    try {
      await client.select(0)
      for (const [i, item] of ['oak_sign', 'cherry_sign'].entries()) {
        const p = at(-1 + 2 * i, 0, 3)
        places.push(p)
        await ctx.give(36, item)
        let from = Date.now()
        await client.use({ ...p, y: p.y - 1 }, 1)
        await fill(`a new ${item}`, p, from, FIRST)
        from = Date.now()
        await client.use(p, 2)
        await fill(`${item}, clicked again`, p, from, THEN)
        await ctx.give(36, 'red_dye')
        await client.use(p, 2)
        if (!await ctx.until(async () => (await written(p))?.color === 'red', 2000)) ctx.problem(`${item}: red dye does nothing`, lines())
        await ctx.give(36, 'honeycomb')
        await client.use(p, 2)
        if (!await ctx.until(async () => await server.count('honeycomb') === 0, 2000)) ctx.problem(`${item}: honeycomb does nothing`, lines())
        await ctx.idle(300)
        from = Date.now()
        await client.use(p, 2)
        await ctx.idle(700)
        if (heard.since(from, /^open_sign_entity$/).length) ctx.problem(`${item}: it is waxed, and the editor opens`)
        await ctx.compare()
      }
    } finally {
      heard.stop()
      for (const p of places) await server.ask(`setblock ${spot(p)} minecraft:air`)
      await server.ask(`clear ${username}`)
    }
  }
}
