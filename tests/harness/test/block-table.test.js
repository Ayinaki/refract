import assert from 'node:assert/strict'
import test from 'node:test'
import { compare, outside, ticks } from '../../../tools/blocks/table.mjs'

const FULL = [[0, 0, 0, 16, 16, 16]]
const LOW = [[0, 0, 0, 16, 14, 16]]
const block = (hit, hardness, dug, needsTool, aim = hit) => ({ hit, aim, hardness, block: { dug, needsTool, use: false } })
const lantern = block([[5, 0, 5, 11, 9, 11]], 3.5, ['pickaxe'], true)
const torch = block([], 0, [], false, [[6, 0, 6, 10, 10, 10]])

test('the parts of a box that another lacks', () => {
  assert.deepEqual(outside(FULL, LOW), [[0, 14, 0, 16, 16, 16]])
  assert.deepEqual(outside(LOW, FULL), [])
  assert.deepEqual(outside(FULL, []), FULL)
})

test('how long a dig takes', () => {
  assert.equal(ticks(lantern, 'pickaxe'), 14)
  assert.equal(ticks(lantern), 350)
  assert.equal(ticks(torch), 0)
  assert.equal(ticks(block(FULL, -1, [], false)), Infinity)
})

test('a lantern shown as a torch', () => {
  assert.deepEqual(compare(lantern, torch), ['not solid for the client', 'one click with its tool', 'one click by hand'])
})

test('a lower stand-in, a higher one, and the block itself', () => {
  const soil = block(FULL, 0.5, ['shovel'], false)
  const sand = block(LOW, 0.5, ['shovel'], false)
  assert.deepEqual(compare(soil, sand), ['lower for the client'])
  assert.deepEqual(compare(sand, soil), ['higher for the client'])
  assert.deepEqual(compare(soil, soil), [])
  assert.deepEqual(compare(soil, undefined), ['unknown state'])
})
