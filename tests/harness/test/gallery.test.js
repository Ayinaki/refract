import test from 'node:test'
import assert from 'node:assert/strict'
import { blocks, biomes, animals, placements, auditGallery, blockName, mobName } from '../lib/gallery.js'

const groups = { blocks, biomes, animals }
function native () {
  const seen = { ready: true }
  for (const [group, samples] of Object.entries(groups)) {
    seen[group] = Object.fromEntries(samples.map(p => [p.name, p.name]))
  }
  return seen
}

test('gallery samples fit the exhibit and do not overlap within a layer', () => {
  assert.deepEqual(Object.values(groups).map(v => v.length), [1311, 68, 48])
  for (const samples of Object.values(groups)) {
    assert.equal(new Set(samples.map(p => p.name)).size, samples.length)
    assert.equal(new Set(samples.map(p => [p.x, p.y, p.z].join())).size, samples.length)
  }
  for (const b of blocks) assert.ok(b.x > 218 && b.x < 292 && b.z > 218 && b.z < 290)
  for (const p of animals) assert.ok(p.x >= 240 && p.x <= 276 && p.z >= 240 && p.z <= 276)
  const commands = [...placements()]
  assert.equal(commands.filter(c => c.startsWith('summon ')).length, animals.length)
  assert.equal(commands.filter(c => c.startsWith('fillbiome ')).length, biomes.length)
  assert.equal(commands.filter(c => c.startsWith('setblock ')).length, blocks.length - 1)
})

test('native names must match and missing samples fail even for old clients', () => {
  const seen = native()
  assert.deepEqual(auditGallery(779, seen).issues, [])
  seen.blocks.crafter = 'air'
  seen.animals.allay = 'bat'
  assert.equal(auditGallery(779, seen).issues.length, 2)
  seen.animals.happy_ghast = 'Ghast'
  Object.assign(seen.blocks, { calcite_pillar: 'quartz_block', icicle: 'cobblestone_wall', sulfur_spike: 'cobblestone_wall' })
  Object.assign(seen.biomes, { dappled_forest: 'forest', cherry_grove: 'flower_forest', pale_garden: 'dark_forest', ice_caves: 'snowy_tundra', lush_caves: 'jungle' })
  const legacy = auditGallery(47, seen)
  assert.deepEqual(legacy.issues, ['blocks.crafter became air'])
  assert.deepEqual(legacy.air, ['crafter'])
  assert.equal(legacy.counts.animals.distinct, animals.length - 1)
  seen.blocks.crafter = 'dispenser'
  assert.deepEqual(auditGallery(47, seen).issues, [])
  seen.blocks.void_air = 'stone'
  assert.deepEqual(auditGallery(47, seen).issues, ['blocks.void_air became stone'])
  seen.blocks.void_air = 'air'
  seen.animals.pig = 'unknown'
  delete seen.blocks.stone
  seen.biomes.badlands = '#300'
  seen.ready = false
  assert.equal(auditGallery(47, seen).issues.length, 4)
})

test('valid IDs still fail when the model, shape or biome is wrong', () => {
  const seen = native()
  seen.animals.happy_ghast = 'cow'
  seen.biomes.cherry_grove = 'plains'
  seen.blocks.icicle = 'stone'
  seen.blocks.calcite_pillar = 'quartz_pillar'
  seen.blocks.sulfur_spike = 'pointed_dripstone'
  assert.equal(auditGallery(770, seen).issues.length, 3)
})

test('only the known missing 1.10 registry IDs have supplemental names', () => {
  assert.equal(blockName(210, 213), 'magma')
  assert.equal(blockName(210, 217), 'structure_void')
  assert.equal(blockName(210, 218), '#218')
  assert.equal(blockName(110, 213), '#213')
  const entity = { entityType: 102, name: 'unknown' }
  assert.equal(mobName(210, entity), 'polar_bear')
  assert.equal(mobName(110, entity), 'unknown')
  assert.equal(mobName(210, { ...entity, entityType: 103 }), 'unknown')
})
