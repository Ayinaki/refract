// Clicks on an `interaction`, the area servers put around furniture, signs and buttons. From 1.19.4 on the client
// has the entity. An older one has to have something else there that it can aim at, all over the area and
// not beside it, and a click on that has to be a click on the area.
import { HOME } from '../context.js'
import { entityData, hit, listen } from '../entities.js'
import { seats } from './riders.js'

/** How wide and high what an area is made of is for a game before 1.19.4, by its name without case and underscores. */
const SIZES = { fallingblock: [0.98, 0.98], fallingsand: [0.98, 0.98], fallingobjects: [0.98, 0.98], bat: [0.5, 0.9], silverfish: [0.4, 0.3] }
const EYE = 1.62

/** How far along the line from `from` to `to` the box is `wide` and `high` that stands at `at`, or null if the line misses it. */
export function reach (from, to, at, wide, high) {
  let [near, far] = [0, 1]
  for (const [a, b, low, top] of [[from.x, to.x, at.x - wide / 2, at.x + wide / 2], [from.y, to.y, at.y, at.y + high], [from.z, to.z, at.z - wide / 2, at.z + wide / 2]]) {
    const d = b - a
    if (Math.abs(d) < 1e-9) { if (a < low || a > top) return null; continue }
    const [one, two] = [(low - a) / d, (top - a) / d]
    near = Math.max(near, Math.min(one, two))
    far = Math.min(far, Math.max(one, two))
  }
  return near <= far ? near : null
}

export default {
  name: 'click-areas',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const old = protocol < 762
    const heard = listen(client)
    const start = Date.now()
    const [x, y, z] = [HOME.x + 0.5, HOME.y, HOME.z + 2.5]
    const me = { x: HOME.x + 0.5, y: HOME.y, z: HOME.z + 0.5 }
    const eye = { ...me, y: me.y + EYE }
    const area = '@e[tag=area,limit=1]'
    const lines = () => ctx.packets(/spawn_entity|passengers|attach_entity|entity_destroy|entity_teleport|use_entity/)

    /** What an old client has that can be aimed at, with its place: what rides is where its mount is. */
    const targets = () => {
      const seated = seats(heard.since(start, /./))
      return Object.values(client.bot.entities).flatMap(e => {
        const size = SIZES[String(e.name).toLowerCase().replaceAll('_', '')]
        const at = client.bot.entities[seated.get(e.id)]?.position ?? e.position
        return size ? [{ id: e.id, at: { x: at.x, y: at.y - client.lift, z: at.z }, size }] : []
      })
    }
    // The middle of the floor of a block that stands in the area, if one does. A click that reaches it first hits the block.
    let block = null
    /** What the player aims at who looks at `to`: its ID and the place on it. */
    const aim = to => {
      if (!old) return { id: client.entityAt({ x, y, z }, 4, 'interaction'), on: { x: 0, y: 0.5, z: 0 } }
      const past = { x: eye.x + (to.x - eye.x) * 3, y: eye.y + (to.y - eye.y) * 3, z: eye.z + (to.z - eye.z) * 3 }
      const wall = (block && reach(eye, past, block, 1, 1)) ?? 1
      const all = targets().map(t => ({ ...t, d: reach(eye, past, t.at, ...t.size) })).filter(t => t.d !== null && t.d < wall).sort((a, b) => a.d - b.d)
      if (!all.length) return null
      const [{ id, at, d }] = all
      return { id, on: { x: eye.x + (past.x - eye.x) * d - at.x, y: eye.y + (past.y - eye.y) * d - at.y, z: eye.z + (past.z - eye.z) * d - at.z } }
    }
    /** One right click as that version's own client makes it: where on it, then plainly, and with nothing done the item and the other hand. */
    const right = async ({ id, on }, holds) => {
      if (!old) return client.useEntity(id)
      const use = fields => client.write('use_entity', { target: id, sneaking: false, ...fields })
      for (const hand of protocol >= 107 ? [0, 1] : [0]) {
        use({ mouse: 2, ...on, hand })
        use({ mouse: 0, hand })
        if (holds && hand === 0) client.useItem()
      }
    }
    const when = async kind => (await entityData(server, area, kind))?.timestamp ?? null
    /** Clicks what is at `to` with both buttons, and sees on the server that it was the area. */
    const click = async (what, to, holds = false) => {
      let target = null
      if (!await ctx.until(() => { target = aim(to); return target?.id != null }, 1500)) return ctx.problem(`${what}: the client has nothing to aim at`, lines())
      await server.ask(`data remove entity ${area} interaction`)
      await server.ask(`data remove entity ${area} attack`)
      await right(target, holds)
      if (!await ctx.until(async () => await when('interaction') !== null, 1500)) ctx.problem(`${what}: a right click doesn't get to the area`, lines())
      hit(client, target.id)
      if (!await ctx.until(async () => await when('attack') !== null, 1500)) ctx.problem(`${what}: a left click doesn't get to the area`, lines())
    }
    /** Ends the area there is. The client hears of it later, and has to before it can aim at the next one. */
    const none = async () => {
      await server.ask('kill @e[type=!minecraft:player]')
      if (!await ctx.until(() => old ? !targets().length : client.entityAt({ x, y, z }, 4, 'interaction') === null, 1500)) ctx.problem('the area is gone, and the client can still aim at it', lines())
    }
    const made = async (nbt, at = `${x} ${y} ${z}`) => {
      await none()
      await server.order(`summon interaction ${at} {Tags:["area"],${nbt}}`)
    }
    try {
      await server.order(`tp ${ctx.username} ${me.x} ${me.y} ${me.z} 0 0`)
      await made('width:1f,height:1f')
      await click('one block', { x, y: y + 0.5, z })
      if (old) {
        for (const [what, dx, h] of [['beside it', 0.7, 0.5], ['above it', 0, 1.25]]) {
          if (aim({ x: x + dx, y: y + h, z: z - 0.5 })) ctx.problem(`the client aims at the area when it looks ${what}`, lines())
        }
      }
      // Around a barrier, as furniture is made: from the front, and from above.
      block = { x, y, z }
      await made('width:1.02f,height:1.02f')
      for (const [what, h, far] of [['front', 0.5, 0], ['top', 1, 0.2]]) await click(`the ${what} of a chair`, { x: x + 0.1, y: y + h, z: z + far })
      block = null
      await made('width:3f,height:3f', `${x} ${y} ${z + 1}`)
      for (const [dx, h] of [[-1.3, 0.1], [0, 1], [1.3, 1.9]]) await click(`3 by 3, ${dx} aside and ${h} up`, { x: x + dx, y: y + h, z: z - 0.5 })
      await made('width:0.6f,height:1.8f')
      await click('as big as a player', { x, y: y + 1.6, z })
      // Two buttons, one right above the other: the upper one is the area.
      await made('width:0.8f,height:0.25f', `${x} ${y + 1.25} ${z}`)
      await server.order(`summon interaction ${x} ${y + 1} ${z} {Tags:["other"],width:0.8f,height:0.25f}`)
      await ctx.idle(300)
      if (old) {
        const [upper, lower] = [aim({ x, y: y + 1.4, z: z - 0.4 }), aim({ x, y: y + 1.1, z: z - 0.4 })]
        if (!upper || !lower) ctx.problem('one of two buttons is not there to aim at', lines())
        await server.ask(`data remove entity ${area} interaction`)
        if (lower) await right(lower)
        await ctx.idle(300)
        if (await when('interaction') !== null) ctx.problem('a click on the lower button is one on the upper button')
      }

      // An ender pearl in the hand stays there.
      await made('width:1f,height:1f')
      await ctx.give(36, 'ender_pearl', 4)
      await client.select(0)
      const before = Date.now()
      await click('with an ender pearl', { x, y: y + 0.5, z }, true)
      const left = await server.ask(`clear ${ctx.username} minecraft:ender_pearl 0`)
      if (!left.some(l => /Found 4 /.test(l))) ctx.problem(`the player had 4 ender pearls and clicked an area: ${left.join(' / ')}`)
      if (old && !heard.since(before, /^(window_items|set_slot)$/).length) ctx.problem('the client threw a pearl that it still has, and is not told')
      await server.order(`clear ${ctx.username}`)

      // On a display, as furniture is made, and moved with it.
      await none()
      await server.order(`summon item_display ${x} ${y + 0.5} ${z} {Tags:["root"],Passengers:[{id:"interaction",Tags:["area"],width:1f,height:1f}]}`)
      await click('on a display', { x, y: y + 1, z })
      await server.order(`tp @e[tag=root] ${x + 1} ${y} ${z}`)
      await ctx.idle(300)
      await click('on a display that moved', { x: x + 1, y: y + 0.5, z })

      // Somebody sits on it. The feet of who does are 0.6 below its top.
      await made('width:1f,height:1f')
      await ctx.idle(300)
      await server.order(`ride ${ctx.username} mount ${area}`)
      if (old) {
        const seat = await ctx.until(() => seatOf(heard, client), 1500)
        if (!seat) ctx.problem('the client doesn\'t sit on the area', lines())
        else if (Math.abs(seat.y - client.lift - (y + 0.75)) > 0.05) ctx.problem(`the client sits on a stand ${seat.y - client.lift - y} above the floor, not 0.75`, lines())
      }
      await server.order(`ride ${ctx.username} dismount`)
      await made('width:0f,height:0f')
      await ctx.idle(200)
      if (old && targets().length) ctx.problem('an area without a size can be aimed at', lines())
      return {}
    } finally {
      heard.stop()
      await server.ask('kill @e[type=!minecraft:player]')
      await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    }
  }
}

/** Where the entity is that the player sits on, by the last packet that said so. The client never hears of its own spawn, so `seats` doesn't know it. */
function seatOf (heard, client) {
  const own = client.selfId?.() ?? client.bot.entity.id
  const last = heard.since(0, /^(set_passengers|attach_entity)$/).filter(({ name, data }) => name === 'set_passengers' ? data.passengers.includes(own) : data.entityId === own && data.vehicleId !== -1).at(-1)
  return last ? client.bot.entities[last.name === 'set_passengers' ? last.data.entityId : last.data.vehicleId]?.position : null
}
