// The sounds the server tells the client to play or stop.
import { listen } from '../player.js'

const SOURCES = ['master', 'music', 'record', 'weather', 'block', 'hostile', 'neutral', 'player', 'ambient', 'voice', 'ui']
/** The sources a client knows: `ui` came with 1.21.6. An older one disconnects on it. */
export const sourcesOf = protocol => protocol >= 771 ? SOURCES : SOURCES.slice(0, 10)

/** `{ source, sound }` of a packet that stops sounds, or null. 1.9 to 1.12.2 use a plugin message; 1.8 has none. */
export function stopped (protocol, name, p) {
  if (name === 'stop_sound') {
    const source = p.source === undefined ? null : typeof p.source === 'string' ? p.source : sourcesOf(protocol)[p.source] ?? `unknown (${p.source})`
    return { source, sound: p.sound || null }
  }
  if (name !== 'custom_payload' || p.channel !== 'MC|StopSound') return null
  const [source, sound] = strings(p.data)
  return { source: source || null, sound: sound || null }
}

function strings (data) {
  const out = []
  for (let at = 0; at < data.length;) {
    const length = data[at]
    out.push(data.subarray(at + 1, at + 1 + length).toString())
    at += 1 + length
  }
  return out
}

export default {
  name: 'sounds',
  timeoutMs: 30000,
  async run (ctx) {
    const { server, client, protocol, username } = ctx
    const stops = []
    const stop = listen(client, (name, p) => { const s = stopped(protocol, name, p); if (s) stops.push(s) })
    try {
      const rows = []
      for (const source of ['record', 'ui']) {
        stops.length = 0
        await server.ask(`stopsound ${username} ${source} minecraft:entity.pig.ambient`)
        await ctx.idle(300)
        const want = sourcesOf(protocol).includes(source) ? source : 'master'
        rows.push({ source, got: stops[0] ?? null })
        if (protocol === 47) continue
        if (stops[0]?.source !== want) ctx.problem(`stopping a sound of ${source} reached the client as ${JSON.stringify(stops[0] ?? null)}, not ${want}`)
      }
      return { rows }
    } finally {
      stop()
    }
  }
}
