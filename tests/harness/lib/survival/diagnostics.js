// The plugin's own account of a run: the lines debug mode writes to the server log.
// docs/dev/DEBUG.md describes them.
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
