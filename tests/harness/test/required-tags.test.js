import assert from 'node:assert/strict'
import test from 'node:test'
import { missingTags, refusesMissingTags, requiredTags } from '../lib/required-tags.js'

test('only 1.16.2 to 1.18.1 refuse a server for its tags', () => {
  for (const protocol of [47, 578, 735, 736, 758, 779]) assert.equal(refusesMissingTags(protocol), false)
  for (const protocol of [751, 753, 754, 755, 756, 757]) assert.equal(refusesMissingTags(protocol), true)
  for (const protocol of [47, 404, 578, 758, 765, 779]) assert.equal(requiredTags(protocol), null)
  for (const protocol of [735, 736, 751, 753, 754, 755, 756, 757]) assert.ok(requiredTags(protocol).get('minecraft:block').length > 80)
  // `game_event` tags came with 1.17, which also names the registries in the packet.
  assert.deepEqual([...requiredTags(754).keys()].sort(), ['minecraft:block', 'minecraft:entity_type', 'minecraft:fluid', 'minecraft:item'])
  assert.ok(requiredTags(755).has('minecraft:game_event'))
})

test('a tag that is missing is named, an empty one is there', () => {
  const lists = { blockTags: 'minecraft:block', itemTags: 'minecraft:item', fluidTags: 'minecraft:fluid', entityTags: 'minecraft:entity_type' }
  const packet = Object.fromEntries(Object.entries(lists).map(([field, registry]) =>
    [field, requiredTags(754).get(registry).map(tagName => ({ tagName, entries: [] }))]))
  assert.deepEqual(missingTags(754, packet), [])
  packet.itemTags = packet.itemTags.filter(t => t.tagName !== 'minecraft:music_discs')
  packet.blockTags = packet.blockTags.filter(t => t.tagName !== 'minecraft:mushroom_grow_block')
  assert.deepEqual(missingTags(754, packet).sort(), ['minecraft:block minecraft:mushroom_grow_block', 'minecraft:item minecraft:music_discs'])
  assert.deepEqual(missingTags(758, { tags: [] }), [])
})
