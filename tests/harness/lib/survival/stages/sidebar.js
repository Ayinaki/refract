// A sidebar as servers build it since 1.20.3: each score has a name of its own to show, and a fixed text or nothing in
// place of its number. A client before that has neither, and gets an objective made of teams (steps.s764_765.sidebar).
import { listen } from '../player.js'
import { words } from './floating-text.js'
import { Scoreboard } from './scoreboard.js'

const OBJECTIVE = 'refract_shop'
const TEAM = 'refract_red'
const LONG = 'A line of sixty letters, which is more than a prefix can hold.'
const UPDATES = 20
/** How much of a line is sure to be there: up to 1.12.2 a prefix, an owner and a suffix have 72 characters, codes included. */
const SURE = 56

/** What the sidebar says from the top, as the client draws it: highest score first, then by owner. */
export function rows (board, slot = 1) {
  const shown = board.slots.get(slot)
  return [...board.scores.values()].filter(s => s.objective === shown && !s.owner.startsWith('#'))
    .sort((a, b) => b.value - a.value || (a.owner.toLowerCase() < b.owner.toLowerCase() ? -1 : 1)).slice(0, 15)
    .map(s => {
      const [team] = [...board.teams].find(([, members]) => members.has(s.owner)) ?? []
      const text = [board.prefixes.get(team), s.name ?? { text: s.owner }, board.suffixes.get(team)].map(words).join('').replace(/§./g, '')
      const fixed = s.format === undefined ? board.fixed.get(shown) : s.format
      return { text: fixed ? `${text} ${words(fixed)}` : text, value: s.value }
    })
}

export default {
  name: 'sidebar',
  timeoutMs: 40000,
  async run (ctx) {
    const { server, client, username } = ctx
    const board = new Scoreboard(ctx.protocol)
    let watch = null
    const stop = listen(client, (name, p) => {
      board.observe(name, p)
      if (watch && /score|teams/.test(name)) watch(name, p)
    })
    const expect = async (what, wanted) => {
      const texts = () => rows(board).map(r => r.text)
      const right = () => {
        const now = texts()
        return now.length === wanted.length && now.every((t, i) => t === wanted[i] || (ctx.protocol <= 340 && t.length >= SURE && wanted[i].startsWith(t)))
      }
      if (!await ctx.until(right, 1500)) ctx.problem(`${what}: the sidebar says ${JSON.stringify(texts())}, not ${JSON.stringify(wanted)}`, ctx.packets(/score|teams/))
    }
    const show = (line, name) => server.ask(`scoreboard players display name ${line} ${OBJECTIVE} ${name}`)
    const mine = () => [...board.teams].filter(([, members]) => members.has(username)).map(([team]) => team).join()
    try {
      await server.ask(`scoreboard objectives add ${OBJECTIVE} dummy {text:"Shop",color:"gold"}`)
      await server.ask(`team add ${TEAM}`)
      await server.ask(`team modify ${TEAM} prefix {text:"[Red] ",color:"red"}`)
      await server.ask(`team join ${TEAM} ${username}`)
      for (const [line, value] of [[username, 5], ['line_1', 4], ['line_2', 3], ['line_3', 2], ['line_4', 1]]) {
        await server.ask(`scoreboard players set ${line} ${OBJECTIVE} ${value}`)
      }
      await server.ask(`scoreboard objectives setdisplay list ${OBJECTIVE}`)
      await server.ask(`scoreboard objectives setdisplay sidebar ${OBJECTIVE}`)
      await expect('names of their owners', [`[Red] ${username}`, 'line_1', 'line_2', 'line_3', 'line_4'])

      await show('line_1', '{text:"Coins: ",color:"gold",extra:[{text:"12",color:"white"}]}')
      await server.ask(`scoreboard players display numberformat line_1 ${OBJECTIVE} fixed {text:"NEW",color:"green"}`)
      await show('line_2', '{text:"--------",color:"gray"}')
      await show('line_3', '{text:"--------",color:"gray"}')
      await show('line_4', `{text:"${LONG}",color:"aqua"}`)
      const whole = [`[Red] ${username}`, 'Coins: 12 NEW', '--------', '--------', LONG]
      await expect('names of their own', whole)
      const list = [...board.scores.values()].find(s => s.objective === board.slots.get(0) && s.owner === username)
      if (list?.value !== 5) ctx.problem(`${username} has ${list?.value} in the player list, not 5`)
      if (!mine() || board.teams.get(mine()).size !== 1) ctx.problem(`${username} is in the team "${mine()}" with ${JSON.stringify([...board.teams.get(mine()) ?? []])}, not alone in the red one`)

      // Nothing may go away for an update, not even for a moment.
      const seen = new Map()
      watch = (name, p) => {
        seen.set(name, (seen.get(name) ?? 0) + 1)
        const now = rows(board).length
        if (now !== whole.length) ctx.problem(`during an update the sidebar has ${now} lines`, p)
      }
      for (let i = 1; i <= UPDATES; i++) await show('line_1', `{text:"Coins: ",color:"gold",extra:[{text:"${12 + i}",color:"white"}]}`)
      await expect('after updates', whole.with(1, `Coins: ${12 + UPDATES} NEW`))
      watch = null
      if (ctx.protocol < 765 && (seen.size !== 1 || seen.get('teams') + (seen.get('scoreboard_team') ?? 0) > UPDATES)) {
        const other = [...seen].filter(([name]) => name !== 'teams' && name !== 'scoreboard_team')
        if (other.some(([name, n]) => name !== 'scoreboard_score' || n > UPDATES)) ctx.problem(`${UPDATES} new names of a line came as ${JSON.stringify([...seen])}`)
      }

      await server.ask(`scoreboard players set line_1 ${OBJECTIVE} 0`)
      await server.ask(`scoreboard players reset line_2 ${OBJECTIVE}`)
      await expect('another order and a line less', [whole[0], '--------', LONG, `Coins: ${12 + UPDATES} NEW`])
      return { rows: rows(board), updates: Object.fromEntries(seen) }
    } finally {
      watch = null
      await server.ask(`scoreboard objectives remove ${OBJECTIVE}`)
      await server.ask(`team remove ${TEAM}`)
      if (!await ctx.until(() => !board.objectives.size && !board.teams.size, 1500)) ctx.problem(`removed on the server, still on the client: ${[...board.objectives, ...board.teams.keys()].join(', ')}`)
      for (const p of new Set(board.problems)) ctx.problem(p)
      stop()
    }
  }
}
