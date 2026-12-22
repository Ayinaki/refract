import assert from 'node:assert/strict'
import test from 'node:test'
import { glide, lookVector } from '../lib/evening/glide.js'
import { fly, open, roam } from '../lib/evening/land.js'
import { homeOf, numbers } from '../lib/evening/player.js'

/** A client on land where `solid(x, y, z)` says what is there. */
function clientOn (solid, at) {
  const sent = []
  return {
    sent, at,
    alive () {}, selfId: () => 1, write () {}, inAir () {},
    position () { return { ...this.at } },
    block: p => solid(p.x, p.y, p.z) ? { air: false, name: 'stone' } : { air: true, name: 'air' },
    soar (p, onGround) { this.at = { x: p.x, y: p.y, z: p.z }; sent.push({ ...p, onGround }) }
  }
}

test('an elytra carries a player far for the height it takes', () => {
  assert.equal(Math.round(lookVector(0, 0).z), 1)
  let motion = { x: 0, y: -0.1, z: 0 }
  let [far, down] = [0, 0]
  for (let n = 0; n < 400; n++) { motion = glide(motion, 0, n < 25 ? 35 : 4); far += motion.z; down -= motion.y }
  assert.ok(far > 400 && far < 600, `${far} blocks`)
  assert.ok(down > 40 && down < 90, `${down} blocks down`)
  assert.ok(Math.abs(motion.x) < 1e-9)
})

test('a flight ends before the hill, not in it', async () => {
  const hill = clientOn((x, y, z) => y < 0 || z >= 12, { x: 0.5, y: 30, z: 0.5 })
  await fly(hill, 0, 4000)
  assert.ok(hill.at.z <= 11.7, `${hill.at.z}`)
  assert.ok(hill.sent.every(p => !p.onGround))
})

test('on foot a player steps up one block and never stands in one', async () => {
  const solid = (x, y, z) => y < (z >= 3 ? 1 : 0)
  const walker = clientOn(solid, { x: 0.5, y: 0, z: 0.5 })
  await roam(walker, 0, 1800, () => 0)
  assert.equal(walker.at.y, 1)
  assert.ok(walker.at.z > 4)
  for (const p of walker.sent) for (const dz of [-0.3, 0.3]) assert.ok(open(walker, p.x, p.y + 0.01, p.z + dz), JSON.stringify(p))
})

test('every player has a house of their own, and the same evening each time', () => {
  assert.equal(new Set(Array.from({ length: 60 }, (_, n) => JSON.stringify(homeOf(n)))).size, 60)
  const [a, b] = [numbers(7), numbers(7)]
  for (let n = 0; n < 20; n++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1) }
})
