import { at } from '../context.js'
import { entityData } from '../entities.js'
import { Mounts, SPEEDS, STICKS, distance, leap } from '../mount.js'
import { ride } from '../player.js'

// Everything a survival player rides and steers, got on with a right click, ridden ahead and got off
// with the sneak key.
const SADDLE = 'equipment:{saddle:{id:"minecraft:saddle",count:1}}'
const KINDS = [
  { what: 'horse', nbt: `Tame:1b,${SADDLE}` },
  { what: 'camel', nbt: SADDLE },
  { what: 'pig', nbt: SADDLE },
  { what: 'strider', nbt: SADDLE },
  { what: 'oak_boat', nbt: '', water: true },
  { what: 'bamboo_raft', nbt: '', water: true },
  { what: 'minecart', nbt: '', rails: true },
  { what: 'happy_ghast', nbt: 'equipment:{body:{id:"minecraft:white_harness",count:1}}', ahead: 2 },
  { what: 'nautilus', nbt: SADDLE, tamed: true, water: true, deep: true }
]
const [TICKS, REST] = [30, 25]
const round = n => Math.round(n * 100) / 100

export default {
  name: 'mounts',
  timeoutMs: 180000,
  async run (ctx) {
    const { server, client } = ctx
    const mounts = new Mounts(ctx)
    const seen = {}
    const p = at(0, 0, 2)
    try {
      const uuid = (await entityData(server, ctx.username, 'UUID')).join(',')
      for (const { what, nbt, water, rails, deep, tamed, ahead = 0 } of KINDS) {
        const own = [nbt, tamed && `Owner:[I;${uuid}]`].filter(Boolean).join(',')
        const [floor, y] = [deep ? -62 : -61, deep ? -61.9 : water ? -60.4 : -60]
        const tag = `mount_${what}`
        const selector = `@e[tag=${tag},limit=1]`
        const where = async () => { const [x, y, z] = await entityData(server, selector, 'Pos') ?? []; return { x, y, z } }
        await server.order(`clear ${ctx.username}`)
        await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
        if (water) await server.order(`fill ${p.x - 1} ${floor} ${p.z - 1} ${p.x + 1} -61 ${p.z + 24} minecraft:water`)
        if (rails) {
          await server.order(`fill ${p.x} -60 ${p.z + 1} ${p.x} -60 ${p.z + 14} minecraft:rail`)
          await server.order(`setblock ${p.x} -61 ${p.z} minecraft:redstone_block`)
          await server.order(`setblock ${p.x} -60 ${p.z} minecraft:powered_rail`)
        }
        const stick = STICKS[what]?.stick ?? null
        if (stick) await ctx.give(36, stick)
        await client.select(0)
        await server.order(`summon minecraft:${what} ${p.x}.5 ${y} ${p.z + ahead}.5 {Silent:1b,Tags:["${tag}"]${own && ',' + own}}`)
        const row = seen[what] = {}
        const id = await ctx.until(() => client.entityAt({ x: p.x + 0.5, y, z: p.z + ahead + 0.5 }, 2), 3000)
        if (!id) { ctx.problem(`the ${what} never reached the client`); continue }
        await ctx.idle(water ? 1000 : 300)
        row.as = mounts.known.get(id)?.type
        await client.useEntity(id)
        if (!await ctx.until(() => mounts.riding === id, 2000)) { ctx.problem(`${what}, shown as ${row.as}: a right click doesn't get the player on it`); await this.away(ctx, selector); continue }
        await ctx.idle(200)
        const { yes, why } = mounts.steers(id, stick)
        row.steers = yes ? 'its own game' : why
        const from = await where()
        const mine = await mounts.drive(id, { forward: true }, { ticks: TICKS, rest: REST, held: stick })
        await ctx.idle(300)
        let to = await where()
        // A cart rolls on, and is somewhere else by the time the client hears of it.
        if (rails) await ctx.until(async () => { const last = to; to = await where(); await ctx.idle(200); return Math.abs(to.z - last.z) < 0.01 }, 6000)
        row.went = round(to.z - from.z)
        const apart = c => Math.hypot(to.x - c.x, to.y - c.y, to.z - c.z)
        let least = apart(mine ?? mounts.position(id))
        // What the server moves may still be going, and the client sees it pass that place a moment later.
        if (!mine) await ctx.until(() => { least = Math.min(least, apart(mounts.position(id))); return least < 0.1 }, 600)
        row.apart = round(least)
        row.corrections = mounts.corrections.length
        if (!mine && !rails) row.answered = mounts.answered
        row.told = mounts.known.get(id).speed === null ? 'no speed' : round(mounts.known.get(id).speed)
        if (!rails) {
          // A strider off lava shivers, and the server tells of a lower speed.
          row.should = round(distance(what, TICKS, REST, mounts.known.get(id).speed ?? SPEEDS[what]))
          // What walks on by itself has gone on while the server answered.
          if (row.went < row.should / 2) ctx.problem(`${what}, shown as ${row.as}: went ${row.went} blocks, not ${row.should} (${row.steers})`)
        } else if (row.went < 3) ctx.problem(`the minecart went ${row.went} blocks`)
        if (row.apart > 0.5) ctx.problem(`${what}: the server and the client have it ${row.apart} blocks apart`)
        if (row.corrections) ctx.problem(`${what}: the server put it back ${row.corrections} times`)
        // 1.8 only asks: for a turn, a jump and a dash. A newer game does these itself.
        if (ctx.protocol < 107 && ['horse', 'camel'].includes(what)) await this.ask(ctx, mounts, { id, what, row, where })
        if (mounts.riding !== id) ctx.problem(`${what}: the player is no longer on it`)
        else if (!await ride(ctx, { shift: true }, () => mounts.riding === null, 2000)) ctx.problem(`${what}: the sneak key doesn't get the player off`)
        await ride(ctx, {}, () => true, 100)
        await this.away(ctx, selector)
        if (water) await server.order(`fill ${p.x - 1} ${floor} ${p.z - 1} ${p.x + 1} -61 ${p.z + 24} minecraft:grass_block`)
        if (rails) {
          await server.order(`fill ${p.x} -60 ${p.z} ${p.x} -60 ${p.z + 14} minecraft:air`)
          await server.order(`setblock ${p.x} -61 ${p.z} minecraft:grass_block`)
        }
      }
    } finally { mounts.stop() }
    await server.order(`clear ${ctx.username}`)
    await server.order(`tp ${ctx.username} 8.5 -60 8.5 0 0`)
    await ctx.idle(500)
    const more = v => ['turned', 'jumped', 'dashed', 'answered'].filter(k => v[k] !== undefined).map(k => `, ${k} ${[v[k]].flat().join('/')}`).join('')
    return { seen, summary: Object.entries(seen).map(([k, v]) => `${k} as ${v.as}: ${v.went}/${v.should ?? '-'} blocks${more(v)}, ${v.apart} apart, ${v.steers}`).join('; ') }
  },

  async ask (ctx, mounts, { id, what, row, where }) {
    const before = await where()
    await mounts.drive(id, { forward: true }, { ticks: 15, rest: 15, yaw: 90 })
    await ctx.idle(300)
    const turned = await where()
    row.turned = [round(turned.x - before.x), round(turned.z - before.z)]
    if (row.turned[0] > -distance(what, 15, 15, SPEEDS[what]) / 2 || Math.abs(row.turned[1]) > 0.5) ctx.problem(`${what}: looking west it went ${row.turned.join(' and ')} blocks along x and z`)
    await mounts.drive(id, { forward: what === 'camel' }, { ticks: 30, jump: true })
    await ctx.idle(300)
    const after = await where()
    if (what === 'horse') {
      row.jumped = [round(mounts.top - turned.y), round(leap())]
      if (Math.abs(row.jumped[0] - row.jumped[1]) > 0.3) ctx.problem(`the horse jumped ${row.jumped[0]} blocks high, not ${row.jumped[1]}`)
    } else {
      row.dashed = round(Math.hypot(after.x - turned.x, after.z - turned.z))
      if (row.dashed < 6) ctx.problem(`the camel dashed ${row.dashed} blocks`)
    }
  },

  // Out of the world: killed here it would leave something for the player to pick up.
  async away (ctx, selector) {
    await ctx.server.order(`ride ${ctx.username} dismount`)
    await ctx.server.ask(`tp ${selector} 8 -400 8`)
  }
}
