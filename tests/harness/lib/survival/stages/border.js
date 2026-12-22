// The world border moves on the client by itself: the server sends where it is, where it goes and how
// long that takes. The client must move it as fast as the server, for a player who is there when it
// starts and for one who joins on the way. So must the time of its warning be the server's.
import { listen } from '../player.js'

// 1.21.11 counts the times in ticks. Older clients count the movement in milliseconds and the
// warning in seconds.
const TICKS = 774

class Border {
  constructor (protocol) {
    Object.assign(this, { protocol, from: 0, to: 0, ms: 0, warning: null })
  }

  move (from, to, time) {
    const ms = Number(time) * (this.protocol >= TICKS ? 50 : 1)
    Object.assign(this, { from, to, ms })
  }

  warn (time) { this.warning = this.protocol >= TICKS ? time / 20 : time }

  /** How many blocks a second the client moves it, on its own clock. */
  speed () { return this.ms > 0 ? (this.to - this.from) / (this.ms / 1000) : 0 }

  see (name, d) {
    // Up to 1.16.5 it is one packet with an action: size, move, centre, all of it, warning time, distance.
    if (name === 'world_border') {
      if (d.action === 0) this.move(d.radius, d.radius, 0)
      if (d.action === 1 || d.action === 3) this.move(d.old_radius, d.new_radius, d.speed)
      // In the packet with all of it the game has the distance first, and minecraft-data calls that the time.
      if (d.action === 3) this.warn(d.warning_blocks)
      if (d.action === 4) this.warn(d.warning_time)
    }
    if (name === 'initialize_world_border' || name === 'world_border_lerp_size') this.move(d.oldDiameter, d.newDiameter, d.speed)
    if (name === 'initialize_world_border' || name === 'world_border_warning_delay') this.warn(d.warningTime)
    if (name === 'world_border_size') this.move(d.diameter, d.diameter, 0)
  }
}

const SPEED = 20
const SECONDS = 12

export default {
  name: 'border',
  timeoutMs: 45000,
  async run (ctx) {
    const { client, server, protocol } = ctx
    const border = new Border(protocol)
    const stop = listen(client, (name, data) => border.see(name, data))
    const wide = async () => Number(/([\d.]+) block/.exec((await server.ask('worldborder get')).join(' '))?.[1])
    const goal = 200 + SPEED * SECONDS
    const moves = (who, of) => {
      if (of.to !== goal || Math.abs(of.speed() - SPEED) > 0.5) ctx.problem(`${who} the border goes to ${of.to} at ${of.speed().toFixed(1)} blocks a second, not to ${goal} at ${SPEED}`, ctx.packets(/border/))
    }
    let guest
    try {
      await server.order('worldborder set 200')
      if (!await ctx.until(() => border.to === 200 && !border.ms)) ctx.problem(`the client has the border ${border.to} blocks wide, not 200`)
      await server.order('worldborder warning time 40s')
      if (!await ctx.until(() => border.warning === 40)) ctx.problem(`the client warns ${border.warning} seconds ahead, not 40`, ctx.packets(/border/))

      await server.order(`worldborder set ${goal} ${SECONDS}s`)
      if (!await ctx.until(() => border.to === goal)) ctx.problem('the client is not told that the border moves')
      if (border.from !== 200) ctx.problem(`for the client the border starts ${border.from} blocks wide, not 200`)
      moves('for the client', border)

      // Who joins on the way hears where it is by then.
      await ctx.idle(2000)
      const theirs = new Border(protocol)
      guest = new client.constructor({ port: client.port, protocol, username: 'RefractEdge', trace: null, report: { parseErrors: [], handlerErrors: [], announced: null }, log: () => {} })
      listen(guest, (name, data) => theirs.see(name, data))
      const before = await wide()
      await guest.connect()
      if (!await ctx.until(() => theirs.to)) ctx.problem('a player who joins is not told about the border')
      const after = await wide()
      if (theirs.from < before - 1 || theirs.from > after + 1) ctx.problem(`a player who joins has the border ${theirs.from} blocks wide, when it goes from ${before} to ${after}`)
      moves('for a player who joins', theirs)
      if (theirs.warning !== 40) ctx.problem(`a player who joins is warned ${theirs.warning} seconds ahead, not 40`)
      return { summary: `${border.speed().toFixed(1)} blocks a second, and ${theirs.speed().toFixed(1)} for a player who joined at ${theirs.from.toFixed(0)}` }
    } finally {
      stop()
      await guest?.quit().catch(() => {})
      await server.ask('worldborder warning time 15s')
      await server.ask('worldborder set 59999968')
    }
  }
}
