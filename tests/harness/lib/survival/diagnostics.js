// The plugin's own account of a run: the lines debug mode writes to the server log.
// docs/dev/DEBUG.md describes them.
import { packetTable } from '../protocol.js'
import { loadVersion } from '../versions.js'

const LINE = /\[refract\] (.*)$/

export function pluginConfig ({ trace = false, username }) {
  const lines = ['debug = true']
  if (trace) lines.push('trace = true', `trace_players = ["${username}"]`, 'trace_lines_per_tick = 200')
  return lines.join('\n') + '\n'
}

/** The faults logged as they happened in these server lines, without the prefix. */
export function faultLines (lines, username) {
  return lines.map(l => LINE.exec(l)?.[1]).filter(l => l && (l.startsWith(`${username}: `) || l.startsWith('Translation error')))
}

/** Trace lines whose packet name matches, without the prefix. */
export function traceLines (lines, re = /./) {
  return lines.map(l => LINE.exec(l)?.[1]).filter(l => l?.startsWith('trace ') && re.test(l.split(' ')[4] ?? ''))
}

/**
 * What the server said of a packet the plugin took too long for, or null. It ends that connection and throws
 * away what the plugin logged in that call, so the packet's own line is missing from the trace.
 */
export function overBudget (lines) {
  const line = lines.find(l => /Plugin refract ran (?:out of|over)/.test(l))
  return line ? withPacketName(line.slice(line.indexOf('Plugin refract ran')).replace(/ \(fault \d+ of \d+\).*$/, '')) : null
}

/** Calcite names the packets of its own version. For an older client's it has only the number: `in play packet 14 of protocol 393`. */
function withPacketName (said) {
  return said.replace(/\bin (\w+) packet (\d+) of protocol (\d+)/, (all, state, id, protocol) => {
    try {
      const name = packetTable(loadVersion(Number(protocol)), state, 'toServer').byId.get(Number(id))
      return name ? `${all} (${name})` : all
    } catch { return all }
  })
}

/** The `n` packets with the largest bodies in these trace lines, each name once: `window_items to the client, 214,312 bytes`. */
export function largestPackets (trace, n = 3) {
  const sizes = new Map()
  for (const [, way, name, size] of trace.map(l => /^trace \S+ (S>C|C>S) \S+ (\S+) \S+ (\d+)B/.exec(l)).filter(Boolean)) {
    const what = `${name} to the ${way === 'S>C' ? 'client' : 'server'}`
    sizes.set(what, Math.max(sizes.get(what) ?? 0, Number(size)))
  }
  return [...sizes].sort((a, b) => b[1] - a[1]).slice(0, n).map(([what, size]) => `${what}, ${size.toLocaleString('en')} bytes`)
}

/** One entry per connection: `{ header, faults, lines }` from the summaries in a server log. */
export function summaries (logText) {
  const out = []
  for (const text of logText.split(/\r?\n/).map(l => LINE.exec(l)?.[1]).filter(l => l !== undefined)) {
    if (text.startsWith('debug summary for ')) out.push({ header: text, faults: [], lines: [] })
    else if (text.startsWith('  ') && out.length) {
      out.at(-1).lines.push(text.trim())
      if (/^ {2}(?:handler_failed|unhandled|unknown_packet|unknown_name|malformed|runaway) x\d/.test(text)) out.at(-1).faults.push(text.trim())
    }
  }
  return out
}
