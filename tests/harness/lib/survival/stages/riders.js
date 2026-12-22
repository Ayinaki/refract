import { listen } from '../entities.js'
import { HOME } from '../context.js'

// Mobs that ride: a chicken on a pig, and a cow in a boat. The client seats a rider only when it has both the
// rider and the mount, so what is told too early counts for nothing.

/** Who sits on what for a client that got `packets`, as a map from rider to mount. */
export function seats (packets) {
  const known = new Set()
  const seated = new Map()
  for (const { name, data } of packets) {
    if (/^(spawn_entity(_living)?|named_entity_spawn)$/.test(name)) known.add(data.entityId)
    else if (name === 'entity_destroy') {
      for (const id of data.entityIds ?? [data.entityId]) {
        known.delete(id)
        for (const [rider, mount] of seated) if (rider === id || mount === id) seated.delete(rider)
      }
    } else if (name === 'attach_entity' && 'leash' in data && !data.leash) {
      if (!known.has(data.entityId)) continue
      if (known.has(data.vehicleId)) seated.set(data.entityId, data.vehicleId)
      else seated.delete(data.entityId)
    } else if (name === 'set_passengers' && known.has(data.entityId)) {
      for (const [rider, mount] of seated) if (mount === data.entityId) seated.delete(rider)
      for (const id of data.passengers) if (known.has(id)) seated.set(id, data.entityId)
    }
  }
  return seated
}

const STILL = 'NoAI:1b,Silent:1b,PersistenceRequired:1b,DeathLootTable:"minecraft:empty"'
const PAIRS = [['pig', 'chicken'], ['oak_boat', 'cow']]

export default {
  name: 'riders',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client } = ctx
    const heard = listen(client)
    const [x, z, away] = [HOME.x + 2.5, HOME.z + 3.5, HOME.z + 300.5]
    try {
      // The mounts wait there, out of the client's sight.
      await server.order(`forceload add ${Math.floor(x)} ${Math.floor(away)}`)
      for (const [mount, rider] of PAIRS) {
        const start = Date.now()
        const pair = () => seats(heard.since(start, /./))
        const lines = () => ctx.packets(/spawn_entity|passengers|attach_entity|entity_destroy/)
        await server.order(`summon ${mount} ${x} -60 ${z} {Tags:["mount"],${STILL},Passengers:[{id:"${rider}",Tags:["rider"],${STILL}}]}`)
        if (!await ctx.until(() => pair().size === 1, 2000)) ctx.problem(`the ${rider} doesn't sit on the ${mount} for the client`, lines())
        // Far enough that the client forgets them, and back.
        await server.order(`tp @e[tag=mount] ${x} -60 ${away}`)
        if (!await ctx.until(() => pair().size === 0, 3000)) ctx.problem(`the ${mount} left, and the client still has it with its rider`, lines())
        await server.order(`tp @e[tag=mount] ${x} -60 ${z}`)
        if (!await ctx.until(() => pair().size === 1, 3000)) ctx.problem(`the ${mount} came back, and the ${rider} doesn't sit on it for the client`, lines())
        await server.ask('kill @e[tag=mount]')
        await server.ask('kill @e[tag=rider]')
        await ctx.idle(300)
      }
      return {}
    } finally {
      heard.stop()
      await server.ask('forceload remove all')
    }
  }
}
