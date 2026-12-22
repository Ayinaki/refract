// Why a stand-in is what it is, where nothing nearer can be done: `[class, items, stand-ins, reason]`. The
// first that fits every item of a row counts. A row without one is open.
const REASONS = []

export function reasonFor (kind, items, shown) {
  return REASONS.find(([c, which, as]) => (c === kind || c === '*') && items.every(i => which.test(i)) && as.test(shown))?.[3] ?? null
}
