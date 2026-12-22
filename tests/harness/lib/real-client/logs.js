// Reads a client's log for trouble, and says which of it a run without Refract does not have.

const HEAD = /^(?:\[stderr\] )?\[[^\]]*\d{1,2}:\d\d:\d\d[^\]]*\] \[([^\]]*)\/(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\](?: \[[^\]]*\])?: ?(.*)$/

/** Whether a line belongs to the one before it: the frames and causes of a stack trace. */
const more = (line) => /^(?:\[stderr\] )?(\s+at |\s*Caused by: |\s*\.\.\. \d+ more|\s+Suppressed: )/.test(line)

/** What stays the same from run to run in a line: no numbers, hashes, addresses or folders. */
export function shape (text) {
  return text
    .replace(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\/[^\s:'"]*\/([^\s/:'"]+)/g, '<dir>/$1')
    .replace(/@[0-9a-f]{4,}/gi, '@<id>')
    .replace(/-?\d+(?:[.,]\d+)*/g, '#')
    .trim()
}

/**
 * The warnings, errors and exceptions in a client's log, in order: `{ level, text, trace, count }`,
 * one for each distinct shape. A line that is not in the log's own form, such as an exception
 * printed straight to the terminal, counts when it names an exception or error.
 */
export function troubles (lines) {
  const found = new Map()
  let current = null
  const add = (level, text) => {
    const key = `${level} ${shape(text)}`
    current = found.get(key)
    if (current) { current.count++; current = { trace: [] }; return }
    current = { level, text, shape: shape(text), trace: [], count: 1 }
    found.set(key, current)
  }
  for (const line of lines) {
    const head = HEAD.exec(line)
    if (head) {
      current = null
      const [, , level, text] = head
      if (level === 'WARN' || level === 'ERROR' || level === 'FATAL') add(level, text)
      continue
    }
    if (more(line)) { if (current && current.trace.length < 40) current.trace.push(line.trim()); continue }
    const bare = line.replace(/^\[stderr\] /, '')
    // The line after a logged error is often the exception itself.
    if (/^[\w.$]+(?:Exception|Error)\b/.test(bare)) {
      if (current && !current.trace.length) current.trace.push(bare)
      else add('EXCEPTION', bare)
    } else if (/^\[stderr\] /.test(line) && bare.trim()) add('STDERR', bare)
  }
  return [...found.values()]
}

/** The troubles of `lines` whose shape `baseline`, a list of shapes, does not have. */
export function newTroubles (lines, baseline) {
  const known = new Set(baseline)
  return troubles(lines).filter(t => !known.has(t.shape))
}

/** Keys the client had no text for and showed raw, in chat lines: `death.attack.x`, `block.minecraft.y`. */
export function rawKeys (lines) {
  const keys = new Set()
  for (const line of lines) {
    const chat = /\[CHAT\] (.*)$/.exec(line)?.[1]
    if (!chat) continue
    for (const m of chat.matchAll(/(?<![\w./:-])[a-z][a-zA-Z_]*(?:\.[a-zA-Z0-9_]+){1,}(?![\w/:])/g)) keys.add(m[0])
  }
  return [...keys]
}

// What a client says by itself on a runner: it has no account, no voice to read aloud with, nobody to
// stream to, and no packs from before to tidy.
const ITS_OWN = [/yggdrasil public key/i, /verify authentication/i, /fetch user properties/i, /profile key pair/i, /realms/i, /twitch stream/, /narrator/i, /deleting old server resource pack/]

/**
 * `lines` without what a game logs for the packets it had still to read when its player left. 1.8.9 logs an error for
 * each, as its world is gone. `gone` is the parts of the log from a leave to the next join, as [from, to].
 */
export function withoutUnread (lines, gone) {
  const kept = []
  let unread = false
  for (const [i, line] of lines.entries()) {
    if (!more(line) && !/^[\w.$]+Exception\b/.test(line)) unread = /Error executing task/.test(line) && gone.some(([from, to]) => i >= from && i < to)
    if (!unread) kept.push(line)
  }
  return kept
}

const SOUND_STOP = /^\[[^\]]*?(\d\d):(\d\d):(\d\d)[^\]]*\] \[Sound engine\/ERROR\](?: \[[^\]]*\])?: Stop: Invalid name parameter\.$/
/** How many seconds from a change of world that line may be. */
const NEAR = 5
const DAY = 24 * 60 * 60

/** The time of day in seconds, as the game's log has it. */
export const timeOfDay = (at = new Date()) => at.getHours() * 3600 + at.getMinutes() * 60 + at.getSeconds()

/**
 * `lines` without one the game's sound engine now and then logs as the player changes worlds, and how often it was there:
 * `{ kept, stops }`. It is the game's own. On Mojang's server, with no Refract near, it came 9 times in 2,000 changes, on 1.14.1,
 * 1.14.3, 1.16.3 and 1.16.5 (runs 51070342787 and 51074217805). `changes` are the times of day of the changes. Away from them it
 * is an error like any other, and so is everything else the sound engine says.
 */
export function withoutSoundStops (lines, changes) {
  const apart = (a, b) => Math.min((a - b + DAY) % DAY, (b - a + DAY) % DAY)
  const kept = lines.filter(line => {
    const at = SOUND_STOP.exec(line)?.slice(1).map(Number)
    return !at || !changes.some(c => apart(c, at[0] * 3600 + at[1] * 60 + at[2]) <= NEAR)
  })
  return { kept, stops: lines.length - kept.length }
}

/** Those of `troubles` that are errors and not the client's own business. */
export function errors (found) {
  // A virtual display has no hand to point with. The game says so in three lines of its own.
  const cursor = found.some(t => /65547: .*cursor shape/.test(t.text)) ? [/65547: /, /^#+ GL ERROR #+$/, /^@ Render$/] : []
  return found.filter(t => ['ERROR', 'FATAL', 'EXCEPTION'].includes(t.level) && ![...ITS_OWN, ...cursor].some(re => re.test(t.text)))
}
