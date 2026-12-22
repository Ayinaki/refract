import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { compareLooks, looksOf } from '../lib/real-client/looks.js'
import { writePng } from '../lib/real-client/picture.js'
import { tour } from '../lib/real-client/tour.js'

const size = { width: 1280, height: 720 }

/** The pictures the tour takes, with their places, without a game or a server. */
async function pictures () {
  const shots = []
  const nothing = async () => ''
  const t = {
    name: 'Nobody',
    server: { feet: 170, lines: [], command () {}, ask: nothing, waitFor: nothing },
    client: { say: nothing, leftClick: nothing, rightClick: nothing },
    display: { ...size, keyDown () {}, keyUp () {}, key () {}, buttonDown () {}, buttonUp () {}, pointer () {} },
    at: p => p.join(' '),
    shot (label, places) { if (places) shots.push({ label, file: `${label}.png`, places }) },
    // A part ends where it asks the server what came of it, which is after its pictures.
    check: async (name, part) => { try { await part({}) } catch {} },
    ...Object.fromEntries(['sleep', 'stand', 'give', 'until', 'has', 'test', 'count', 'click', 'clickAt', 'sameInventory', 'leaveAndJoin'].map(n => [n, nothing]))
  }
  await tour(t)
  return shots
}

/** A picture where every pixel has the color `paint` gives it. */
const picture = (paint) => {
  const at = Buffer.alloc(size.width * size.height * 3)
  for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) at.set(paint(x, y), (y * size.width + x) * 3)
  return writePng({ ...size, at })
}

test('the places of the tour are on the screen, and one wrong item in a slot is found', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-looks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const shots = await pictures()
  assert.deepEqual(shots.map(s => s.label), ['chat and a command', 'breaking pale_oak_log', 'breaking sulfur', 'breaking leaf_litter', 'three blocks placed', 'chest', 'crafting', 'a cow and a copper golem', 'played on'])
  const plain = picture(() => [120, 130, 140])
  for (const { file } of shots) fs.writeFileSync(path.join(dir, file), plain)
  const recorded = looksOf(shots, dir)
  assert.equal(Object.values(recorded).flatMap(p => Object.values(p)).length, 22)
  for (const places of Object.values(recorded)) for (const look of Object.values(places)) assert.equal(look, Array(9).fill('78828c').join(' '))
  assert.deepEqual(compareLooks(recorded, recorded), { places: 22, most: 0, wrong: [] })

  // The sword in the chest, a quarter of whose pixels have another color. The slots beside it stay as they are.
  const sword = shots.find(s => s.label === 'chest')
  fs.writeFileSync(path.join(dir, sword.file), picture((x, y) => x % 2 && y % 2 && x >= 516 && x < 548 && y >= 228 && y < 260 ? [40, 130, 140] : [120, 130, 140]))
  const { wrong } = compareLooks(looksOf(shots, dir), recorded)
  assert.equal(wrong.length, 1)
  assert.match(wrong[0], /^chest, sword: \d+ off$/)
})

test('a place that has gone or is new is told', () => {
  const recorded = { chest: { sword: 'ff0000', planks: '00ff00' } }
  assert.deepEqual(compareLooks({ chest: { sword: 'fe0103' } }, recorded).wrong, ['no picture of chest, planks'])
  assert.deepEqual(compareLooks({ chest: { sword: 'ff0000', planks: '00ff00', flowers: '000000' } }, recorded).wrong, ['chest, flowers is new, so nothing to compare it with'])
})
