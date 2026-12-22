// A click on a recipe in 1.12. That client has the recipes built in and works out itself which item goes where.
// It moves the items on its own side and tells the server of each one in `prepare_crafting_grid`. 1.12.1 and
// later name the recipe instead.

/** The only version that does so. */
export const MOVES_ITSELF = 335

const is = (id, damage = null) => raw => raw.blockId === id && (damage === null || raw.itemDamage === damage)
const TAKES = { c: is(4), p: is(5), l: is(17, 1), w: is(35, 0) }
// The recipes the stages click, by 1.12's number.
const LAYOUTS = new Map([
  [36, ['www', 'ppp']], [60, ['p', 'p']], [63, ['l']], [310, ['ccc', 'c c', 'ccc']], [360, ['pp', 'pp']], [376, ['ppp', 'p p', 'ppp']]
])
const FULL = 64

/**
 * The moves of a click on recipe `id` in a window with these wire stacks: `wide` slots a row in the grid, and
 * hotbar slot `held` in the hand. With `all`, as many as there are ingredients for.
 */
export function recipeMoves (id, stacks, { wide, held = 0, all = false }) {
  const layout = LAYOUTS.get(id)
  if (!layout) throw new Error(`no layout for 1.12's recipe ${id}`)
  const now = stacks.map(raw => !raw || raw.blockId === -1 ? null : { raw, kind: `${raw.blockId}:${raw.itemDamage}`, n: raw.itemCount })
  const first = wide === 3 ? 10 : 9
  const at = i => i < 9 ? first + 27 + i : first + i - 9
  const places = [...Array(36).keys()]
  const entry = (stack, craftingSlot, playerSlot) => ({ item: { ...stack.raw, itemCount: 1 }, craftingSlot, playerSlot })
  const cells = layout.flatMap((row, y) => [...row].map((letter, x) => ({ slot: 1 + y * wide + x, letter }))).filter(c => c.letter !== ' ')
  const grid = [...Array(wide * wide).keys()].map(i => i + 1)

  // The same recipe once more adds one of each.
  const there = grid.filter(slot => now[slot])
  const again = there.length === cells.length && cells.every(c => now[c.slot] && TAKES[c.letter](now[c.slot].raw))
  let times = again ? Math.min(...cells.map(c => now[c.slot].n)) + 1 : 1

  // What is in the grid goes back, one at a time: to the stack in the hand, another of its kind, or an empty slot.
  const returnEntry = []
  for (const slot of there) {
    const stack = now[slot]
    for (; stack.n > 0; stack.n--) {
      const room = i => now[at(i)]?.kind === stack.kind && now[at(i)].n < FULL
      let to = [held, ...places].find(room)
      to ??= places.find(i => !now[at(i)])
      if (to === undefined) return { returnEntry: [], prepareEntry: [] }
      now[at(to)] ??= { raw: stack.raw, kind: stack.kind, n: 0 }
      now[at(to)].n++
      returnEntry.push(entry(stack, slot, to))
    }
    now[slot] = null
  }

  // One kind of item in each slot of the grid, as many times as asked for.
  const choose = times => {
    const have = new Map()
    for (const i of places) if (now[at(i)]) have.set(now[at(i)].kind, (have.get(now[at(i)].kind) ?? 0) + now[at(i)].n)
    const kinds = new Map(places.map(i => now[at(i)]).filter(Boolean).map(s => [s.kind, s.raw]))
    return cells.map(({ slot, letter }) => {
      const kind = [...kinds.keys()].find(k => TAKES[letter](kinds.get(k)) && have.get(k) >= times)
      if (kind) have.set(kind, have.get(kind) - times)
      return { slot, kind }
    })
  }
  const enough = times => choose(times).every(c => c.kind)
  if (all) for (times = FULL; times > 1 && !enough(times);) times--
  const prepareEntry = []
  if (enough(times)) {
    for (const { slot, kind } of choose(times)) {
      for (let n = 0; n < times; n++) {
        const from = places.find(i => now[at(i)]?.kind === kind)
        prepareEntry.push(entry(now[at(from)], slot, from))
        if (--now[at(from)].n === 0) now[at(from)] = null
      }
    }
  }
  return { returnEntry, prepareEntry }
}
