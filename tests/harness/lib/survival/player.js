// What a player does with the keys, told as that version's own client tells it, and what the server
// makes of it. For stages about the player's own state.
import fs from 'node:fs'
import path from 'node:path'

/** Writes a packet on either driver. */
export function send (client, name, fields) {
  if (client.wire) client.wire.write(name, fields)
  else client.send(name, fields)
}

const action = (client, actionId) => send(client, 'entity_action', { entityId: client.selfId(), actionId, jumpBoost: 0 })

/**
 * Presses and lets go of the sneak and sprint keys on foot. Up to 1.21.1 a client tells of both in
 * `entity_action`; from 1.21.2 `player_input` has the keys held; from 1.21.6 it alone tells of sneaking.
 */
export class Keys {
  constructor (client) {
    this.client = client
    this.held = { sneak: false, sprint: false }
  }

  set (next) {
    const { client, held } = this
    const now = { ...held, ...next }
    if (client.protocol >= 768) this.input({ shift: now.sneak, sprint: now.sprint })
    if (now.sneak !== held.sneak && client.protocol <= 770) action(client, now.sneak ? 'start_sneaking' : 'stop_sneaking')
    if (now.sprint !== held.sprint) action(client, now.sprint ? 'start_sprinting' : 'stop_sprinting')
    this.held = now
  }

  /** `player_input`, for 1.21.2 and newer. */
  input (keys) {
    send(this.client, 'player_input', { inputs: { forward: false, backward: false, left: false, right: false, jump: false, shift: false, sprint: false, ...keys } })
  }
}

/**
 * Does what a client does in a vehicle until `done()`: it turns each tick and doesn't move. Up to 1.21.1
 * it tells of its keys each tick as well, later when they change. `keys` has `forward`, `left`, `jump`
 * and `shift`. Returns whether `done()` came true within `ms`.
 */
export async function ride (ctx, keys, done, ms = 2000) {
  const { client } = ctx
  const old = client.protocol <= 767
  const wire = client.wire
  const write = wire?.write
  const tell = (name, fields) => wire ? write.call(wire, name, fields) : client.send(name, fields)
  // mineflayer walks on in a vehicle, which no client does.
  if (wire) wire.write = function (name, fields) { return /^(?:position|position_look|look|flying)$/.test(name) ? undefined : write.call(this, name, fields) }
  try {
    if (!old) new Keys(client).input(keys)
    const deadline = Date.now() + ms
    while (!await done()) {
      if (Date.now() > deadline) return false
      const onGround = false
      tell('look', { yaw: 0, pitch: 0, onGround, flags: { onGround, hasHorizontalCollision: false } })
      if (old) tell('steer_vehicle', { sideways: keys.left ? 0.98 : 0, forward: keys.forward ? 0.98 : 0, jump: (keys.jump ? 1 : 0) | (keys.shift ? 2 : 0) })
      await ctx.idle(50)
    }
    return true
  } finally {
    if (wire) wire.write = write
  }
}

const FLAGS = ['is_sneaking', 'is_sprinting', 'is_swimming', 'is_fall_flying', 'is_flying', 'is_on_ground', 'is_on_fire']

/** The names in FLAGS that the server says are true of the player. `execute as` says nothing when a test fails. */
export async function flags (server, names = FLAGS) {
  const on = []
  for (const name of names) {
    const answer = await server.ask(`execute as ${server.username} if predicate {type:"minecraft:entity_properties",entity:"this",predicate:{"minecraft:flags":{${name}:true}}}`)
    if (answer.some(l => /Test passed/.test(l))) on.push(name)
    else if (answer.length) throw new Error(`cannot read ${name}: ${answer.join(' / ')}`)
  }
  return on
}

/**
 * A second client of the same version beside the player. `see()` is what it has of them: the names of
 * the shared flags that are set and, from 1.14 on, the pose by number. `client` is the client itself.
 * Close it with `quit()`.
 */
export async function watcher (ctx, name = 'RefractEye') {
  const { client, server } = ctx
  const other = new client.constructor({ port: client.port, protocol: client.protocol, username: name, trace: null, report: { parseErrors: [], handlerErrors: [], announced: null }, log: () => {} })
  await other.connect()
  const p = client.position()
  await server.order(`tp ${name} ${p.x} ${p.y} ${p.z + 5} 180 0`)
  const id = client.selfId()
  if (!await ctx.until(() => other.hasEntity(id), 5000)) throw new Error('the second client never saw the player')
  return {
    client: other,
    see () {
      const data = other.bot ? other.bot.entities[id]?.metadata : other.world.mobs.get(id)?.metadata
      const bits = (other.bot ? data?.[0] : data?.get('shared_flags')) ?? 0
      const pose = client.protocol < 477 ? undefined : (other.bot ? data?.[6] : data?.get('pose')) ?? 0
      return { sneaking: Boolean(bits & 2), sprinting: Boolean(bits & 8), pose }
    },
    quit: () => other.quit()
  }
}

/** Calls `fn(name, data)` for every packet the client gets, after the client has read it. Returns the undo. */
export function listen (client, fn) {
  const { observe } = client
  client.observe = function (name, data) { observe.call(this, name, data); fn(name, data) }
  return () => { client.observe = observe }
}

/** The entries of one of the client's own registries, such as `effects`. */
export function registry (client, name) {
  if (client.bot) return client.bot.registry[`${name}Array`]
  return JSON.parse(fs.readFileSync(path.join(client.version.dataDir, `${name}.json`), 'utf8'))
}
