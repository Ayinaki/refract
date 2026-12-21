// To other dimensions and back, and through death. Each makes a new player on the client, which then
// has only what the server tells it again: the place, the bars, the attributes, the items.
import { HOME, at, spot } from '../context.js'
import { Mirror, agree, attribute, send } from '../player.js'

const HERE = `${HOME.x}.5 ${HOME.y} ${HOME.z}.5`
const MODES = ['survival', 'creative', 'adventure', 'spectator']

export default {
  name: 'worlds',
  timeoutMs: 150000,
  async run (ctx) {
    const { server, client, username: me, protocol } = ctx
    const mine = new Mirror(client)
    const rows = []
    const over = 'minecraft:overworld'
    const both = async name => [await attribute(server, name), mine.attribute(name)]
    // Only the Overworld is moved up for clients without its lowest blocks.
    const shift = () => mine.world === over ? 0 : client.lift ?? 0
    const place = () => { const p = client.position(); return { ...p, y: p.y + shift() } }

    /** Everything about the player that a new one on the client has to be told again. */
    const arrived = async (when, world, { effects = true, moved = true } = {}) => {
      if (!await ctx.until(async () => mine.world === world && await server.data('Dimension') === world, 20000)) {
        ctx.problem(`${when}: the server has the player in ${await server.data('Dimension')} and the client in ${mine.world}`)
        return
      }
      const row = await agree(ctx, when, async () => {
        const [x, y, z] = await server.data('Pos')
        const p = place()
        return {
          x: [x, p.x], y: [y, p.y], z: [z, p.z],
          health: [await server.data('Health'), mine.health],
          food: [await server.data('foodLevel'), mine.food],
          level: [await server.data('XpLevel'), mine.level],
          bar: [await server.data('XpP'), mine.bar],
          'max health': await both('max_health'),
          speed: await both('movement_speed'),
          ...protocol >= 107 ? { armor: await both('armor') } : {},
          effects: [(await server.data('active_effects') ?? []).length, mine.effects.size],
          'game mode': [MODES[await server.data('playerGameType')], client.gameMode()],
          'the inventory sent again': [true, mine.hasItems]
        }
      }, 6000)
      rows.push(row)
      // A client whose new player holds another slot than it last said tells the server so.
      if (await server.data('SelectedItemSlot') !== mine.slot) await client.select(mine.slot)
      if (effects !== mine.effects.size > 0) ctx.problem(`${when}: the client has ${mine.effects.size} effects`)
      await ctx.compare()
      if (!moved) return
      // The ground is there and the server follows the client again.
      const p = place()
      const under = client.block({ x: Math.floor(p.x), y: Math.floor(p.y - 0.5) - shift(), z: Math.floor(p.z) })
      if (!under || under.air) ctx.problem(`${when}: under the client is ${under ? 'air' : 'nothing loaded'}`)
      const [x0, , z0] = await server.data('Pos')
      const mark = server.mark()
      await client.walkTo(p.x - 1.5, p.z)
      await ctx.idle(300)
      const [x, , z] = await server.data('Pos')
      const now = place()
      if (Math.hypot(x - x0, z - z0) < 0.8) ctx.problem(`${when}: the client walks and the server doesn't move it`)
      if (Math.hypot(x - now.x, z - now.z) > 0.2) ctx.problem(`${when}: the client is at ${now.x.toFixed(1)} ${now.z.toFixed(1)} and the server has it at ${x.toFixed(1)} ${z.toFixed(1)}`)
      const refused = server.since(mark, /moved too quickly|moved wrongly/).length
      if (refused) ctx.problem(`${when}: the server refused ${refused} moves`)
    }

    try {
      await server.order('gamerule minecraft:keep_inventory true')
      // So that the portals can be taken away while the player is elsewhere.
      await server.order(`forceload add ${HOME.x - 8} ${HOME.z - 8} ${HOME.x + 7} ${HOME.z + 7}`)
      await server.order(`attribute ${me} minecraft:max_health base set 30`)
      await server.order(`effect give ${me} minecraft:speed 600 1`)
      await server.order(`effect give ${me} minecraft:instant_health 1 5`)
      await server.order(`xp set ${me} 12 levels`)
      await server.order(`xp set ${me} 9 points`)
      await server.order(`item replace entity ${me} armor.chest with minecraft:iron_chestplate`)
      await ctx.give(9, 'oak_log', 7)
      await ctx.give(39, 'stone', 3)
      await client.select(3)
      mine.slot = 3
      await ctx.idle(300)
      await server.order(`damage ${me} 3 minecraft:generic`)

      // A Nether portal of the smallest size, with the player beside it.
      await server.order(`gamerule minecraft:players_nether_portal_default_delay 1`)
      await server.order(`tp ${me} ${HOME.x}.5 ${HOME.y} ${HOME.z + 3}.5 0 0`)
      await server.order(`fill ${spot(at(-1, -1, 0))} ${spot(at(2, 3, 0))} minecraft:obsidian`)
      await server.order(`fill ${spot(at(0, 0, 0))} ${spot(at(1, 2, 0))} minecraft:nether_portal[axis=x]`)
      await server.order(`tp ${me} ${HERE} 0 0`)
      await arrived('through a Nether portal', 'minecraft:the_nether', { moved: false })
      await server.order('execute in minecraft:the_nether run fill 2 99 2 14 99 14 minecraft:stone')
      await server.order('execute in minecraft:the_nether run fill 2 100 2 14 103 14 minecraft:air')
      await server.order(`execute in minecraft:the_nether run tp ${me} 8.5 100 8.5`)
      await ctx.idle(1000)
      await arrived('in the Nether', 'minecraft:the_nether')
      await server.order(`execute in ${over} run fill ${spot(at(-1, 0, 0))} ${spot(at(2, 3, 0))} minecraft:air`)
      await server.order(`execute in ${over} run fill ${spot(at(-1, -1, 0))} ${spot(at(2, -1, 0))} minecraft:grass_block`)
      await server.order(`execute in ${over} run tp ${me} ${HERE} 0 0`)
      await arrived('back from the Nether', over)

      await server.order(`tp ${me} ${HERE} 0 0`)
      await server.setBlock(HOME, 'end_portal')
      await arrived('through an End portal', 'minecraft:the_end')
      await server.order(`execute in ${over} run setblock ${spot(HOME)} minecraft:air`)
      const won = ctx.until(() => mine.won, 8000)
      await server.order(`execute in minecraft:the_end at ${me} run setblock ~ ~ ~ minecraft:end_portal`)
      if (!await won) ctx.problem('out of the End: the client is not told to show the credits')
      send(client, 'client_command', client.bot ? { payload: 0, actionId: 0 } : { actionId: 'perform_respawn' })
      await arrived('after the credits', over)

      await server.order(`spawnpoint ${me} ${HOME.x - 3} ${HOME.y} ${HOME.z - 3}`)
      const count = mine.respawns
      await server.order(`kill ${me}`)
      if (!await ctx.until(() => mine.respawns > count, 8000)) throw new Error('no respawn')
      await arrived('after a death', over, { effects: false })
      const p = client.position()
      if (Math.hypot(p.x - HOME.x + 2.5 + 1.5, p.z - HOME.z + 2.5) > 1) ctx.problem(`after a death: the client is at ${p.x.toFixed(1)} ${p.z.toFixed(1)} and not at the spawn point`)
    } finally {
      mine.stop()
      await server.ask(`execute in ${over} run tp ${me} ${HERE} 0 0`)
      await server.ask(`execute in ${over} run setblock ${spot(HOME)} minecraft:air`)
      await server.ask(`spawnpoint ${me} ${spot(HOME)}`)
      await server.ask(`forceload remove ${HOME.x - 8} ${HOME.z - 8} ${HOME.x + 7} ${HOME.z + 7}`)
      await server.ask(`attribute ${me} minecraft:max_health base set 20`)
      await server.ask(`effect clear ${me}`)
      await server.ask(`xp set ${me} 0 levels`)
      await server.ask(`xp set ${me} 0 points`)
      await server.ask('gamerule minecraft:keep_inventory false')
      await server.ask('gamerule minecraft:players_nether_portal_default_delay 80')
      await ctx.idle(500)
    }
    return { rows }
  }
}
