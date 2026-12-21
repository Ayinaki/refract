import assert from 'node:assert/strict'
import test from 'node:test'
import nbt from 'prismarine-nbt'
import { audit, collectTranslations, targetData } from '../lib/registry-audit.js'
import { loadVersion } from '../lib/versions.js'

// Mutate a single registry without a dump of the server's data. Other missing
// registries are deliberately reported and excluded only from these assertions.
function check (protocol, name, value, entry = 'sample') {
  const id = 'minecraft:' + name
  const registries = [{ id, entries: [{ key: 'minecraft:' + entry, id: 0, value }] }]
  const report = audit(protocol, { registries, tags: [] }, targetData(loadVersion(protocol)))
  return report.issues.filter(i => i.registry === id)
}

test('the same named sound can be valid natively and fatal on a translated client', () => {
  const chicken = { adult_sounds: { step_sound: 'minecraft:entity.chicken_picky.step' } }
  assert.deepEqual(check(778, 'chicken_sound_variant', chicken), [])
  assert.deepEqual(check(777, 'chicken_sound_variant', chicken, 'picky'), [{
    registry: 'minecraft:chicken_sound_variant', entry: 'minecraft:picky',
    field: 'adult_sounds.step_sound', reason: 'unknown sound event', value: 'minecraft:entity.chicken_picky.step'
  }])
  const song = { sound_event: 'minecraft:music_disc.flurry', description: {}, comparator_output: 1, length_in_seconds: 60 }
  assert.equal(check(767, 'jukebox_song', song)[0].field, 'sound_event')
  song.sound_event = { sound_id: 'custom:resource' }
  assert.deepEqual(check(767, 'jukebox_song', song), [])
  const biome = { effects: { music: [{ data: { sound: 'minecraft:music.overworld.sulfur_caves' } }] } }
  assert.equal(check(751, 'worldgen/biome', biome)[0].field, 'effects.music.0.data.sound')
})

test('the wolf codec changes shape at 26.1 even when every name resolves', () => {
  const flat = Object.fromEntries(['ambient', 'death', 'growl', 'hurt', 'pant', 'whine'].map(action =>
    [action + '_sound', 'minecraft:entity.wolf.' + action]))
  const nested = { adult_sounds: flat, baby_sounds: flat }
  assert.deepEqual(check(775, 'wolf_sound_variant', nested), [])
  assert.deepEqual(check(774, 'wolf_sound_variant', flat), [])
  assert.ok(check(773, 'wolf_sound_variant', nested).some(i => i.field === 'whine_sound'))
  assert.ok(check(775, 'wolf_sound_variant', flat).some(i => i.field === 'baby_sounds.whine_sound'))
})

test('a dimension needs every field of the client it is sent to', () => {
  const nether = {
    has_skylight: 0, has_ceiling: 1, infiniburn: '#minecraft:infiniburn_nether', logical_height: 128, ambient_light: 0.1,
    ultrawarm: 1, natural: 0, bed_works: 0, respawn_anchor_works: 1, piglin_safe: 1, has_raids: 0,
    coordinate_scale: 8, effects: 'minecraft:the_nether', min_y: 0, height: 256,
    monster_spawn_light_level: 7, monster_spawn_block_light_limit: 15
  }
  for (const protocol of [751, 758, 759, 765, 773]) assert.deepEqual(check(protocol, 'dimension_type', nether, 'the_nether'), [])
  // What Mojang's own 1.20.4 client refused: Refract had taken out a light level that was a plain number.
  const { monster_spawn_light_level: _, ...without } = nether
  assert.deepEqual(check(758, 'dimension_type', without, 'the_nether'), [])
  for (const protocol of [759, 765, 767]) {
    assert.deepEqual(check(protocol, 'dimension_type', without, 'the_nether').map(i => [i.entry, i.field, i.reason]),
      [['minecraft:the_nether', 'monster_spawn_light_level', 'missing required field']])
  }
  assert.deepEqual(check(736, 'dimension_type', nether).map(i => i.field), ['shrunk'])
  assert.deepEqual(check(775, 'dimension_type', nether).map(i => i.field), ['has_ender_dragon_fight'])
})

test('armor materials and trim template items use different target registries', () => {
  const trim = { ingredient: 'minecraft:copper_ingot', asset_name: 'copper', item_model_index: 0.5, override_armor_materials: { 'minecraft:copper': 'copper_darker', 'minecraft:iron': 'iron_darker' } }
  const issues = check(767, 'trim_material', trim)
  assert.deepEqual(issues.map(i => i.value), ['minecraft:copper'])
  for (const pattern of ['flow', 'bolt']) {
    const data = { template_item: 'minecraft:' + pattern + '_armor_trim_smithing_template' }
    assert.equal(check(765, 'trim_pattern', data)[0].reason, 'unknown item')
    assert.deepEqual(check(766, 'trim_pattern', data), [])
  }
})

test('missing configuration, known-pack holes and out-of-range tag targets fail closed', () => {
  const { observe, result } = collectTranslations(767)
  observe('registry_data', { id: 'minecraft:damage_type', entries: [
    { key: 'minecraft:a', value: nbt.comp({}) }, { key: 'minecraft:b' }
  ] })
  assert.throws(result, /missing finish_configuration/)
  observe('tags', { tags: [{ tagType: 'minecraft:damage_type', tags: [{ tagName: 'test:bad', entries: [0, 2] }] }] })
  observe('finish_configuration', {})
  observe('login', {})
  const report = result()
  assert.equal(report.counts.tagIds, 2)
  assert.ok(report.issues.some(i => i.reason === 'missing registry' && i.registry === 'minecraft:dimension_type'))
  assert.ok(report.issues.some(i => i.entry === 'minecraft:b' && i.reason.includes('known packs')))
  assert.ok(report.issues.some(i => i.reason === 'unknown tag target' && i.value === 2))
})

test('Play IDs cover both slot sentinels and packed section changes', () => {
  for (const protocol of [47, 393, 401, 404, 477]) {
    const { observe, result } = collectTranslations(protocol)
    observe('login', {})
    const empty = protocol < 393 ? { blockId: -1 } : protocol <= 401 ? { itemId: -1 } : { present: false }
    observe('window_items', { items: [empty, { itemId: 99999 }] })
    observe('multi_block_change', { records: [{ blockId: 0 }, { blockId: 99999 }] })
    if (protocol === 477) observe('spawn_entity', { type: 99999 })
    const { issues } = result()
    assert.deepEqual(issues.map(i => i.registry), protocol === 477 ? ['block_state', 'item', 'entity_type'] : ['block_state', 'item'])
    assert.ok(issues.every(i => i.value === 99999))
  }
})

test('built-in tags become synchronized and stale indices fail on either side', () => {
  const tags = [{ tagType: 'minecraft:painting_variant', tags: [{ tagName: 'test:group', entries: [0, 29, 30] }] }]
  const old = audit(766, { tags, registries: [] }, targetData(loadVersion(766)))
  assert.deepEqual(old.issues.filter(i => i.reason === 'unknown tag target').map(i => i.value), [30])
  const registries = [{ id: 'minecraft:painting_variant', entries: [{ key: 'test:one', id: 0, value: {} }] }]
  const modern = audit(767, { tags, registries }, targetData(loadVersion(767)))
  assert.deepEqual(modern.issues.filter(i => i.reason === 'unknown tag target').map(i => i.value), [29, 30])
})

test('empty Play coverage or incorrect legacy object numbering cannot certify a stage', () => {
  const { observe, result } = collectTranslations(47)
  observe('login', {})
  assert.equal(result(['blocks', 'container', 'entities']).issues.length, 3)
  observe('spawn_entity', { type: 2 })
  observe('spawn_entity_living', { type: 92 })
  observe('spawn_entity_living', { type: 30 })
  assert.deepEqual(result(['entities']).issues, [])
  observe('spawn_entity', { type: 92 })
  assert.deepEqual(result().issues.map(i => i.registry), ['object_type'])
})

test('1.10 and 1.13.1 use their own block state boundaries', () => {
  const old = targetData(loadVersion(210))
  assert.ok(old.states.has(213 << 4))
  assert.ok(old.states.has((216 << 4) | 8))
  assert.ok(!old.states.has(218 << 4))
  assert.ok(old.mobs.has(102))
  assert.ok(!targetData(loadVersion(110)).states.has(213 << 4))
  const states = targetData(loadVersion(401)).states
  assert.ok(states.has(8598))
  assert.ok(!states.has(8599))
  assert.ok(!targetData(loadVersion(393)).states.has(8598))
})

test('registry reports correct stale sound lists without accepting the next release', () => {
  const sounds = targetData(loadVersion(762)).sounds
  assert.ok(sounds.has('minecraft:music.overworld.cherry_grove'))
  assert.ok(!sounds.has('minecraft:music.overworld.forest'))
  assert.equal(targetData(loadVersion(766)).sounds.size, 1607)
  assert.equal(targetData(loadVersion(757)).sounds.size, 1203)
})
