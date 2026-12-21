// Faults that are understood, reported and not fixed yet. A stage whose every problem is matched by
// an entry is `known` and does not fail the run. An entry that matches nothing is reported as
// stale, so it is noticed when the fix lands: `remove` says what to take out then.
// `race: true` is for a fault that only shows sometimes. Its absence proves nothing, so it is never
// stale and a clean run is `unseen`, not `pass`.
const TEXT_FIX = 'Remove when chat keys the client lacks are translated, one entry per group of keys.'

export const KNOWN = [
  {
    stage: 'fast-clicks', from: 47, to: 754, race: true,
    matches: /^a ghost stack stays on the cursor|^the client still holds 15 birch_log(?::2)? on its cursor$/,
    reason: 's754_755 sends each click with an empty cursor, so the server never corrects a cursor that ends empty',
    remove: 'Remove when --latency 200 --click-gap 200 leaves no ghost on any version up to 754. Without the fix that hits every time.'
  },
  {
    stage: 'teleport', from: 47, to: 47, race: true,
    matches: /^the server takes moves from before a teleport for new ones/,
    reason: 's047_107 confirms a teleport as it passes, before the client has heard of it',
    remove: 'Remove when --latency 100 shows no refused move on 1.8.9. Without the fix there are more than ten.'
  },
  {
    stage: 'refused', from: 47, to: 758,
    matches: /^dirt: the server refused the dig, but the client shows air$|^block 10 -60 9: server has dirt, client shows air$/,
    reason: 'the acknowledgement of 1.19, which tells the client to look again, is dropped for older ones (docs/steps/notes/s758_759.md)',
    remove: 'Remove when 1.18.2 and older get the block back after a refused dig.'
  },
  {
    stage: 'text', from: 47, to: 316,
    matches: /shows the key (?:chat\.type\.advancement\.|advancements\.)/,
    reason: 'versions before 1.12 have no advancements in their language file', remove: TEXT_FIX
  },
  {
    stage: 'text', from: 47, to: 340,
    matches: /shows the key entity\.minecraft\./,
    reason: 'versions before 1.13 name a creature entity.Zombie.name', remove: TEXT_FIX
  },
  {
    stage: 'text', from: 47, to: 578,
    matches: /shows the key chat\.square_brackets/,
    reason: 'versions before 1.16 have no chat.square_brackets', remove: TEXT_FIX
  },
  {
    stage: 'substitute', from: 47, to: 777,
    matches: /without its real name/,
    reason: 'a substitute does not carry the name of the item it stands for',
    remove: 'Remove when substitutes are named (steps/legacy-items).'
  }
]

/**
 * `{ status, known, stale }` of a stage. `status` is `pass`, `known`, `unseen`, `fixed` or `fail`;
 * `known` has the entries that applied and `stale` the ones that should have and did not.
 */
export function judge (stage, protocol, problems, known = KNOWN) {
  const entries = known.filter(k => k.stage === stage && protocol >= k.from && protocol <= k.to)
  const used = new Set()
  let covered = true
  for (const p of problems) {
    const hits = entries.filter(k => k.matches.test(p.problem))
    if (!hits.length) covered = false
    for (const k of hits) used.add(k)
  }
  const missing = entries.filter(k => !used.has(k))
  const stale = missing.filter(k => !k.race).map(({ reason, remove }) => ({ reason, remove }))
  const status = !covered ? 'fail' : problems.length ? 'known' : stale.length ? 'fixed' : missing.length ? 'unseen' : 'pass'
  return { status, known: [...used].map(({ reason, remove }) => ({ reason, remove })), stale }
}
