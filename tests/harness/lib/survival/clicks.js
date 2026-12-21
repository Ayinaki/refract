// What a click does to the player's own window, as the client predicts it before the server has
// answered. Works on wire stacks of any version.
import { isEmpty } from './items.js'

const { stringify } = JSON
const kind = s => stringify([s.itemId ?? s.blockId, s.itemDamage ?? 0, s.nbtData ?? null, s.components ?? [], s.removeComponents ?? []])

/**
 * `{ slots, cursor }` after a click. `slots` holds only the slots that change, and an empty stack
 * is null. Mode 0 is a left (0) or right (1) click, mode 2 a number key with the hotbar slot as
 * `button`. Slot -999 is outside the window. Plain stacks of up to 64 only.
 */
export function predictClick (slots, cursor, slot, button, mode) {
  const read = s => isEmpty(s) ? null : s
  const some = (stack, itemCount) => itemCount > 0 ? { ...stack, itemCount } : null
  const held = read(cursor)
  if (mode === 2) return { slots: { [slot]: read(slots[36 + button]), [36 + button]: read(slots[slot]) }, cursor: held }
  if (slot === -999) return { slots: {}, cursor: held && some(held, button === 0 ? 0 : held.itemCount - 1) }
  const there = read(slots[slot])
  if (!held) {
    if (!there) return { slots: {}, cursor: null }
    // The result slot gives everything it has.
    const take = button === 0 || slot === 0 ? there.itemCount : Math.ceil(there.itemCount / 2)
    return { slots: { [slot]: some(there, there.itemCount - take) }, cursor: some(there, take) }
  }
  if (there && kind(there) !== kind(held)) return { slots: { [slot]: held }, cursor: there }
  const had = there?.itemCount ?? 0
  const put = Math.min(button === 0 ? held.itemCount : 1, 64 - had)
  return { slots: { [slot]: some(held, had + put) }, cursor: some(held, held.itemCount - put) }
}
