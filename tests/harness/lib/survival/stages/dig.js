import { at, spot } from '../context.js'

const WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'cherry', 'dark_oak', 'pale_oak', 'mangrove', 'poplar']
const LEAVES = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'cherry', 'dark_oak', 'pale_oak', 'mangrove', 'red_poplar', 'orange_poplar', 'yellow_poplar', 'azalea', 'flowering_azalea']
const AXE = 'iron_axe'
const PICK = 'iron_pickaxe'

// By hand: birch and oak whole, and everything soft. A hand log takes 3 s, so the other species
// get an axe, unless every one is asked for by hand.
export function digList (byHand = false) {
  const list = []
  for (const wood of WOODS) for (const part of ['log', 'planks']) list.push([`${wood}_${part}`, byHand || ['birch', 'oak'].includes(wood) ? null : AXE])
  for (const name of ['birch_log', 'birch_planks', 'crimson_stem', 'crimson_planks', 'warped_stem', 'warped_planks', 'bamboo_block', 'bamboo_planks']) list.push([name, AXE])
  for (const kind of LEAVES) list.push([`${kind}_leaves`, null])
  for (const name of ['dirt', 'grass_block', 'sand', 'gravel', 'glass', 'white_wool', 'dandelion', 'short_grass', 'torch', 'wheat[age=7]']) list.push([name, null])
  for (const name of ['stone', 'cobblestone', 'coal_ore', 'iron_ore', 'diamond_ore', 'deepslate']) list.push([name, PICK])
  return list
}

// Four places around the bot, dug in turn: one can be watched for a rollback while the next is dug.
const PLACES = [at(2, 0, 0), at(0, 0, 2), at(-2, 0, 0), at(0, 0, -2)]

export default {
  name: 'dig',
  timeoutMs: 240000,
  async run (ctx) {
    const { server, client } = ctx
    const results = []
    const watching = new Map()
    let tool = null
    try {
      for (const [index, [block, wanted]] of digList(process.env.REFRACT_SURVIVAL_HAND === '1').entries()) {
        const pos = PLACES[index % PLACES.length]
        const name = block.replace(/\[.*$/, '')
        await watching.get(spot(pos))
        if (tool !== wanted) {
          if (wanted) await ctx.give(36, wanted)
          await client.select(wanted ? 0 : 8)
          tool = wanted
        }
        const under = { ...pos, y: pos.y - 1 }
        if (name === 'wheat') await server.setBlock(under, 'farmland[moisture=7]')
        const seen = await ctx.put(pos, block)
        if (!seen) continue
        const row = { block: name, tool: wanted ?? 'hand', shown: seen.name, ms: client.digMs(pos), serverMs: null }
        results.push(row)
        const started = Date.now()
        let back = null
        let finished = false
        const off = client.watchBlock(pos, now => { if (finished && !now.air) back ??= now.name })
        await client.dig(pos, { ms: row.ms })
        finished = true
        const gone = await ctx.until(() => server.hasBlock(pos, 'air'), 1200)
        row.serverMs = gone ? Date.now() - started : null
        // The next block is dug elsewhere while this place is watched for a second.
        const watch = (async () => {
          await ctx.idle(1000)
          off()
          const now = client.block(pos)
          if (!gone) {
            ctx.problem(`${name} (${row.tool}, ${row.ms} ms): the server still has it, the client shows ${now?.name}${now?.air ? ', a ghost hole' : ''}`,
              ctx.packets(/block_dig|block_change|acknowledge/, started))
          } else if (back || !now?.air) ctx.problem(`${name} (${row.tool}, ${row.ms} ms): broken on the server, but came back on the client as ${back ?? now?.name}`)
          await server.setBlock(pos, 'air')
          if (name === 'wheat') await server.setBlock(under, 'grass_block')
          await server.ask('kill @e[type=minecraft:item]')
        })()
        watch.catch(() => {}) // It is thrown where the place is used next, or at the end.
        watching.set(spot(pos), watch)
        // A tick's rest, as a client waits between two blocks.
        await ctx.idle(60)
      }
      await Promise.all(watching.values())
    } finally {
      // No watch may reach into the next stage.
      await Promise.allSettled(watching.values())
    }
    return { note: 'dig times come from the client data of mineflayer, for the block this client shows', blocks: results }
  }
}
