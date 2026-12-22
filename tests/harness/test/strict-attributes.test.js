import test from 'node:test'
import assert from 'node:assert/strict'
import { Attributes } from '../lib/strict-attributes.js'

const told = (entityId, ...keys) => ['update_attributes', { entityId, properties: keys.map(key => ({ key, value: 1, modifiers: [] })) }]

test('an old game has only some attributes, and only on some entities', () => {
  const old = new Attributes(47)
  old.faults('login', { entityId: 1 })
  old.faults('spawn_entity_living', { entityId: 2, type: 100 })
  assert.deepEqual(old.faults(...told(1, 'generic.maxHealth', 'generic.movementSpeed')), [])
  assert.deepEqual(old.faults(...told(1, 'generic.attackSpeed', 'generic.armor')), ['entity 1 has no generic.attackSpeed in this game', 'entity 1 has no generic.armor in this game'])
  assert.deepEqual(old.faults(...told(2, 'horse.jumpStrength')), [])
  assert.equal(old.faults(...told(3, 'horse.jumpStrength')).length, 1)
})

test('1.15.2 has flying speed on a bee, and attack speed on players alone', () => {
  const game = new Attributes(578)
  game.faults('spawn_entity_living', { entityId: 2, type: 4 })
  game.faults('named_entity_spawn', { entityId: 3 })
  assert.deepEqual(game.faults(...told(2, 'generic.flyingSpeed', 'generic.armor')), [])
  assert.deepEqual(game.faults(...told(3, 'generic.attackSpeed', 'generic.luck')), [])
  assert.equal(game.faults(...told(2, 'generic.attackSpeed')).length, 1)
})

test('from 1.16 on the game goes on without it', () => {
  assert.deepEqual(new Attributes(735).faults(...told(1, 'anything')), [])
})
