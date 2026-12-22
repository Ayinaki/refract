// Where a click lands: the first block outline the line from the player's eye meets. A client works
// it out from the blocks it is shown, so a stand-in with another outline takes the click elsewhere.
const EYE = 1.62
const REACH = 4.5
const AXES = ['x', 'y', 'z']
// Faces as the protocol numbers them, by axis and side.
const FACES = [[4, 5], [0, 1], [2, 3]]

/** Yaw and pitch, as the game counts them, of the line from `from` to `to`. */
export function angles (from, to) {
  const [dx, dy, dz] = AXES.map(a => to[a] - from[a])
  return { yaw: Math.atan2(-dx, dz) * 180 / Math.PI, pitch: -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI }
}

/** Where a line enters a box: `{ t, face }`, or null. A line that starts inside meets the far side, as in the game's own clip. */
function enter (from, way, box) {
  let near = -Infinity
  let far = Infinity
  let face = null
  for (const [i, a] of AXES.entries()) {
    if (Math.abs(way[a]) < 1e-9) {
      if (from[a] < box[i] || from[a] > box[i + 3]) return null
      continue
    }
    const sides = [(box[i] - from[a]) / way[a], (box[i + 3] - from[a]) / way[a]]
    const first = way[a] > 0 ? 0 : 1
    if (sides[first] > near) { near = sides[first]; face = FACES[i][first] }
    far = Math.min(far, sides[1 - first])
  }
  return near <= far && near >= 0 ? { t: near, face } : null
}

/**
 * What a player at `feet` clicks who aims at `to`. `outline(pos)` gives the boxes of a block, in
 * sixteenths. Returns `{ pos, face, cursor, yaw, pitch }`, or null for a click in the air.
 */
export function aim (feet, to, outline) {
  const eye = { x: feet.x, y: feet.y + EYE, z: feet.z }
  const far = Math.hypot(...AXES.map(a => to[a] - eye[a]))
  const way = Object.fromEntries(AXES.map(a => [a, (to[a] - eye[a]) / far]))
  let best = null
  const seen = new Set()
  for (let d = 0; d <= REACH + 0.01; d += 0.02) {
    const pos = Object.fromEntries(AXES.map(a => [a, Math.floor(eye[a] + way[a] * d)]))
    const id = `${pos.x} ${pos.y} ${pos.z}`
    if (seen.has(id)) continue
    seen.add(id)
    for (const b of outline(pos)) {
      const box = [0, 1, 2, 0, 1, 2].map((n, i) => pos[AXES[n]] + b[i] / 16)
      const hit = enter(eye, way, box)
      if (hit && hit.t <= REACH && (!best || hit.t < best.t - 1e-9)) best = { ...hit, pos }
    }
    // Outlines stay within a block of their own, a few reach half a block up.
    if (best && d > best.t + 1) break
  }
  if (!best) return null
  const at = Object.fromEntries(AXES.map(a => [a, Math.min(1, Math.max(0, Math.round((eye[a] + way[a] * best.t - best.pos[a]) * 1e6) / 1e6))]))
  return { pos: best.pos, face: best.face, cursor: at, ...angles(eye, to) }
}

/** The middle of the side of `boxes` a player at `feet` would point at: the top of a low block, the front of a high one. */
export function middle (pos, boxes) {
  const low = [0, 1, 2].map(i => Math.min(...boxes.map(b => b[i])))
  const high = [3, 4, 5].map(i => Math.max(...boxes.map(b => b[i])))
  return { x: pos.x + (low[0] + high[0]) / 32, y: pos.y + (low[1] + high[1]) / 32, z: pos.z + (low[2] + high[2]) / 32 }
}
