// What a client's clicks did against what the same clicks do for a 26.4.1 player.
// More than before is what lay around, such as a composter's bone meal.
const spent = n => Math.max(0, n ?? 0)
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
// What the second click of `place`, on the block just placed, can change: the block and those around it.
const AGAIN = new Set(['0,0,-2', '0,0,-1', '0,0,-3', '0,1,-2', '0,-1,-2', '1,0,-2', '-1,0,-2'])
const without = o => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !AGAIN.has(k)))
/** The changes in one order, whichever came first. */
export const sorted = o => Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => a < b ? -1 : 1))

/**
 * Two cases' changes without what chance does: how old a fire is and where it goes on to, and where a dragon egg lands.
 * A fire has to be there for both, and what else changed counts where both have it.
 */
export function withoutChance (key, was, is) {
  const fire = o => Object.values(o).some(s => /^(?:soul_)?fire\b/.test(s))
  const burning = fire(was) && fire(is)
  const keep = (o, other) => sorted(Object.fromEntries(Object.entries(o)
    .filter(([pos, s]) => !(burning && !(pos in other)) && !(key.startsWith('use dragon_egg|') && s === 'dragon_egg'))
    .map(([pos, s]) => [pos, s.replace(/^fire\[age=\d+/, 'fire[age=0')])))
  return [keep(was, is), keep(is, was)]
}

/** The block and the side a click met, or null. */
export const met = click => click?.hit?.split(' ').slice(0, 2).join(' ') ?? null

const FRONT = { north: 3, south: 2, east: 4, west: 5 }
/** The same for a block that is clicked on one of four sides of the player, told as if it lay ahead. */
export function metAhead ({ side, click }) {
  if (!click?.hit) return null
  const [pos, face] = click.hit.split(' ')
  const [x, y, z] = pos.split(',').map(Number)
  const [right, away] = { north: [x, -z], south: [-x, z], east: [z, x], west: [-z, -x] }[side]
  return `${right || 0},${y},${away || 0} ${Number(face) === FRONT[side] ? 'front' : { 0: 'down', 1: 'up' }[face] ?? 'side'}`
}

const keysOf = round => round.kind === 'place'
  ? [`place ${round.item}${round.water ? ' in water' : ''}`]
  : round.blocks.map(b => `use ${b.block}${b.state}|${round.held ?? 'hand'}`)

/** The rounds with a case that differs, or that has no result. */
export function differing (rounds, reference, results) {
  const keys = new Set(compareUse(reference, results).rows.map(r => r.key))
  return rounds.filter(round => keysOf(round).some(k => keys.has(k) || !results[k]))
}

/**
 * `{ rows, counts, elsewhere }`: one row per case that differs, `kind` saying how. `elsewhere` counts the clicks that met
 * another block or another side of it, because the form of the block is another for this client: those aren't compared.
 */
export function compareUse (reference, results) {
  const rows = []
  let elsewhere = 0
  const add = (kind, key, detail) => rows.push({ kind, key, ...detail })
  for (const [key, r] of Object.entries(results)) {
    const want = reference[key]
    if (!want) { add('not in the reference', key, {}); continue }
    const clicks = r.clicks ?? { click: r.click }
    const unanswered = Object.entries(clicks).filter(([, c]) => c?.hit && !c.answered).map(([n, c]) => `${n} ${c.hit}`)
    if (unanswered.length) add('no answer for the client\'s guess', key, { unanswered })
    if (want.varies) continue
    if (r.click && !r.click.hit) {
      if (Object.keys(want.changes).length || want.window || want.heard) add('can\'t be clicked', key, { start: r.start, want: want.changes })
      continue
    }
    if (r.click && want.met && want.met !== metAhead(r)) { elsewhere++; continue }
    const moved = !!r.clicks && 'again' in want && want.again !== met(r.clicks.again)
    if (moved) elsewhere++
    const [was, is] = withoutChance(key, ...[want.changes, r.changes].map(o => moved ? without(o) : o ?? {}))
    if (!same(was, is)) {
      const [w, i] = [Object.keys(was), Object.keys(is)]
      const names = o => Object.values(o).map(s => s.replace(/\[.*/, '')).sort()
      const kind = !i.length ? 'nothing happens' : !w.length ? 'something happens' : !same(w, i) ? 'other places' : !same(names(was), names(is)) ? 'another block' : 'another state'
      add(kind, key, { want: was, got: is, clicks })
    } else if (!moved && (r.left !== want.left || spent(r.click?.spent) !== spent(want.spent))) add('another count left', key, { want: want.left ?? -want.spent, got: r.left ?? -r.click?.spent })
    if (!!r.click?.window !== !!want.window) add(want.window ? 'no window' : 'an unexpected window', key, {})
    // A spawner tells its clients each time it starts anew, clicked or not.
    if (r.click && !key.startsWith('use spawner|') && !same(r.click.heard, want.heard)) add('another effect', key, { want: want.heard, got: r.click.heard })
  }
  const counts = {}
  for (const { kind } of rows) counts[kind] = (counts[kind] ?? 0) + 1
  return { rows, counts, elsewhere }
}
