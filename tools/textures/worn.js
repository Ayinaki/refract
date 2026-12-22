// How the items 1.9 to 1.13.2 lack get their look.
//
// These games pick a model by how worn a stack is (`damage`, the part of its uses that is gone) and by
// whether that shows (`damaged`), and only for items that wear out. A stack that can't break shows no
// wear, whatever number it has. So an item goes as another that wears out, its *base*, with a number
// that is its own:
//
// - Not worn: unbreakable, with its number among the base's looks, from 1.
// - Worn: the base's uses are cut in stretches, and each has a few uses for every look, behind each
//   other. Which stretch says how worn it is, as finely as the bar can show, and where in it whose look.
//
// A real base that would land among those is moved to the nearest use that is free, a few at most.
// The engine does the counting (engine/textures/worn.calx, which has the same numbers).
import { bare, edit, text } from './files.js'

/** How many uses a look has in a stretch. The game itself wears a sword by up to two before the server says so. */
const WIDE = 3
/** More stretches than the bar's 13 pixels. */
const MOST = 24

/** How a base that has `uses` and `looks` worn looks is cut: how many stretches, and how long. */
export function stretches (uses, looks) {
  const count = Math.min(MOST, Math.floor(uses / (WIDE * (looks + 1) + 1)))
  if (!count) throw new Error(`${looks} looks don't fit in ${uses} uses`)
  return { count, long: Math.floor(uses / count) }
}

/**
 * The model of `base`, which lasts `uses`, with `looks`, a model for each number from 1 on, of which the
 * first `worn` are of items that wear out themselves.
 */
export function wornModel ({ newest, client }, base, uses, looks, worn) {
  const file = `models/item/${base}.json`
  const own = client.json(file)
  // The first match from the end counts, and "damaged" at 0 holds for a worn stack too.
  const from = (n, damaged) => ({ ...(damaged && { damaged: 1 }), ...(n && { damage: Number(((n - 0.5) / uses).toFixed(6)) }) })
  const itself = predicate => [{ predicate, model: `item/${base}` }, ...(own.overrides ?? []).map(o => ({ predicate: { ...predicate, ...o.predicate }, model: o.model }))]
  const overrides = [...(own.overrides ?? []), ...looks.map((model, i) => ({ predicate: from(i + 1), model })), ...itself(from(looks.length + 1)), ...itself(from(0, true))]
  if (worn) {
    const { count, long } = stretches(uses, worn)
    for (let i = 0; i < count; i++) {
      for (let k = 1; k <= worn; k++) overrides.push({ predicate: from(i * long + WIDE * k, true), model: looks[k - 1] })
      overrides.push(...itself(from(i * long + WIDE * (worn + 1), true)))
    }
  }
  const { parent, textures, overrides: _, ...more } = own
  if (!Object.keys(more).length) return text({ parent, textures, overrides })
  // The newest client has the same file but for the pictures' names and the overrides.
  const s = newest.read(file).toString('utf8')
  const same = ({ parent, textures, overrides, ...rest }) => JSON.stringify([bare(parent), rest])
  if (same(newest.json(file)) !== same(own)) throw new Error(`${client.version}: the model of ${base} is held another way now`)
  const at = /"textures"\s*:\s*\{[^}]*\}/.exec(s)
  return edit(file, [[at.index, at[0].length, `"textures":${JSON.stringify(textures)}`], [s.lastIndexOf('}'), 0, `,"overrides":${JSON.stringify(overrides)}`]])
}
