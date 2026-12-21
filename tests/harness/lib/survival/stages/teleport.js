// The server moves a player who is walking. Moves the client sent before it heard of the teleport
// are still on their way then, and must not count as moves from the new place.
import { HOME } from '../context.js'

// Far enough apart that a move from one to the other is one the server refuses.
const PLACES = [{ x: 8.5, z: -15.5 }, { x: 8.5, z: 8.5 }]
const TRIES = 6
const far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)
const text = p => `${p.x.toFixed(1)} ${p.z.toFixed(1)}`

export default {
  name: 'teleport',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, client } = ctx
    const latency = ctx.options.latency ?? 0
    const rows = []
    for (let n = 0; n < TRIES; n++) {
      const mark = server.mark()
      const from = client.position()
      const to = PLACES[n % PLACES.length]
      let stop = false
      const walk = client.walkTo(from.x + 8, from.z, () => stop)
      await ctx.idle(400)
      await server.order(`tp ${ctx.username} ${to.x} ${HOME.y} ${to.z}`)
      await ctx.idle(latency)
      stop = true
      await walk
      await ctx.idle(800 + 2 * latency)
      const [x, , z] = await server.data('Pos')
      const at = client.position()
      rows.push({ to: text(to), server: text({ x, z }), client: text(at), undone: far({ x, z }, to) > 4 || far(at, to) > 4, refused: server.since(mark, /moved too quickly|moved wrongly/).length })
    }
    const undone = rows.filter(r => r.undone)
    const refused = rows.reduce((n, r) => n + r.refused, 0)
    const summary = `${refused} moves refused and ${undone.length} teleports undone in ${TRIES} teleports (${latency} ms latency)`
    if (refused) ctx.problem(`the server takes moves from before a teleport for new ones and pulls the player back: ${summary}`)
    if (undone.length) ctx.problem(`the player is back where they walked: ${summary}, such as to ${undone[0].to}: server ${undone[0].server}, client ${undone[0].client}`)
    return { summary, refused, undone: undone.length, tries: TRIES, latency, rows }
  }
}
