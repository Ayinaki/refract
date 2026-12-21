// Resolve the data a client reads after the wire decoder has accepted the packet.
// This is the vanilla Calcite configuration contract, without negotiated known packs.
import fs from 'node:fs'
import path from 'node:path'
import minecraftData from 'minecraft-data'
import nbt from 'prismarine-nbt'
import { clientLibrary, gameVersionOf, loadVersion } from './versions.js'

const soundDeltas = JSON.parse(fs.readFileSync(new URL('./sound-deltas.json', import.meta.url)))
const added = [
  [735, 'dimension_type'],
  [751, 'worldgen/biome'],
  [759, 'chat_type'],
  [762, 'trim_pattern trim_material damage_type'],
  [766, 'wolf_variant banner_pattern'],
  [767, 'painting_variant enchantment jukebox_song'],
  [768, 'instrument'],
  [770, 'wolf_sound_variant pig_variant frog_variant cat_variant cow_variant chicken_variant test_environment test_instance'],
  [771, 'dialog'],
  [774, 'zombie_nautilus_variant timeline'],
  [775, 'pig_sound_variant cat_sound_variant cow_sound_variant chicken_sound_variant world_clock'],
  [776, 'sulfur_cube_archetype'],
  [777, 'decorated_pot_pattern block_transformer worldgen/block_state_provider'],
  [778, 'block_sound_set dispense_behavior']
]
const key = name => name.includes(':') ? name : 'minecraft:' + name
const armor = new Set('leather chainmail iron gold diamond turtle netherite armadillo'.split(' ').map(key))
// The fields a client's `DimensionType` codec requires (`fieldOf`, not `optionalFieldOf`), with the first
// and last protocol that has them, from the client jars. One missing field in one dimension disconnects.
const dimension = [
  [735, Infinity, 'has_skylight has_ceiling infiniburn logical_height ambient_light'],
  [735, 773, 'ultrawarm natural bed_works respawn_anchor_works piglin_safe has_raids'],
  [735, 736, 'shrunk'],
  [751, Infinity, 'coordinate_scale'],
  [751, 773, 'effects'],
  [755, Infinity, 'min_y height'],
  [759, Infinity, 'monster_spawn_light_level monster_spawn_block_light_limit'],
  [775, Infinity, 'has_ender_dragon_fight']
]
const wolf = 'ambient_sound death_sound growl_sound hurt_sound pant_sound whine_sound'.split(' ')

export function targetData (version) {
  // Protocol 485 has a wire-only supplement. Use its documented registry alias.
  // As in prepareRegistry, 1.13.1 has 1.13.2's block and item IDs but still uses short slots.
  const md = version.protocol >= 776 ? null : minecraftData(clientLibrary(version.protocol).version)
  const numeric = version.protocol === 401 ? minecraftData('1.13.2') : md
  function rows (name) {
    const registry = name === 'blocks' || name === 'items' ? numeric : md
    const list = registry ? registry[name + 'Array'] : JSON.parse(fs.readFileSync(path.join(version.dataDir, name + '.json')))
    if (!list?.length) throw new Error('missing target ' + name)
    return list
  }
  const old = version.protocol < 477
  const index = rows => new Set(Object.keys(rows).map(Number))
  const mobs = old ? index(md.mobs) : null
  // Vanilla's 1.8.9, 1.9 and 1.10.2 entity lists register ArmorStand as
  // living ID 30. These minecraft-data versions list only its object ID 78.
  if (version.protocol <= 210) mobs.add(30)
  const names = list => new Set(list.map(row => key(row.name)))
  const ids = list => new Set(list.map(row => row.id))
  const blockRows = rows('blocks')
  const itemRows = rows('items')
  const states = new Set()
  const airStates = new Set()
  for (const block of blockRows) {
    const air = ['air', 'void_air', 'cave_air'].includes(block.name)
    for (let n = block.minStateId; n <= block.maxStateId; n++) {
      states.add(n)
      if (air) airStates.add(n)
    }
  }
  // minecraft-data's 1.10 list stops at 212. See the 1.10 boundary tests in
  // s316_335 for the five numeric blocks and the missing polar bear.
  if (version.protocol === 210) {
    mobs.add(102)
    for (let id = 213; id <= 217; id++) states.add(id << 4)
    states.add((216 << 4) | 4)
    states.add((216 << 4) | 8)
  }
  if (!states.size) throw new Error('missing block state IDs')
  const delta = soundDeltas[version.protocol]
  const sounds = version.protocol < 751 ? new Set() : delta
    ? new Set(minecraftData(gameVersionOf(delta.base)).soundsArray.map(row => key(row.name)))
    : names(rows('sounds'))
  if (delta) {
    for (const name of delta.remove) sounds.delete(name)
    for (const name of delta.add) sounds.add(name)
  }
  return {
    states, airStates, blockRows, itemRows,
    objects: old ? index(md.objects) : null,
    mobs,
    sounds,
    items: names(itemRows),
    ids: new Map([['minecraft:block', ids(blockRows)], ['minecraft:item', ids(itemRows)], ['minecraft:entity_type', ids(rows('entities'))]])
  }
}

// Keep only the registry packets and a bounded set of distinct play IDs.
// Do not retain chat, account, or packet captures in the report.
export function collectTranslations (protocol) {
  const packets = []
  const states = new Set()
  const items = new Set()
  const entities = new Set()
  const objects = new Set()
  let entered = false
  function slot (s) {
    if (!s || s.present === false || s.itemCount === 0 || s.blockId === -1) return
    const id = s.itemId ?? s.blockId
    if (id === -1 && (protocol === 393 || protocol === 401)) return
    if (id != null) items.add(id)
  }
  function observe (name, data) {
    if (!entered) {
      if (name === 'login') {
        entered = true
        if (protocol >= 735 && protocol < 764) packets.push({ name: 'registry_data', data: { codec: data.dimensionCodec } })
      } else if (protocol >= 764 && ['registry_data', 'tags', 'finish_configuration'].includes(name)) packets.push({ name, data })
    }
    if (name === 'block_change') states.add(data.type)
    if (name === 'multi_block_change') {
      for (const record of data.records) states.add(protocol < 751 ? record.blockId : Math.floor(Number(record) / 4096))
    }
    if (name === 'set_slot') slot(data.item)
    if (name === 'window_items') for (const item of data.items) slot(item)
    if (name === 'spawn_entity_living') entities.add(data.type)
    if (name === 'spawn_entity') {
      if (protocol < 477) objects.add(data.type)
      else entities.add(data.type)
    }
  }
  function result (passed = []) {
    const target = targetData(loadVersion(protocol))
    const report = audit(protocol, configuration(protocol, packets), target)
    if (!entered) report.issues.push({ reason: 'missing Play login' })
    for (const [registry, values, valid] of [
      ['block_state', states, target.states], ['item', items, target.ids.get('minecraft:item')],
      ['entity_type', entities, target.mobs ?? target.ids.get('minecraft:entity_type')],
      ['object_type', objects, target.objects]
    ]) {
      report.counts[registry] = values.size
      for (const value of values) {
        if (!valid.has(value)) report.issues.push({ registry, reason: 'unknown Play ID', value })
      }
    }
    // An observer wired to the wrong packet names must not silently pass.
    if (passed.includes('blocks') && !states.size) report.issues.push({ reason: 'no block updates inspected' })
    if (passed.includes('container') && !items.size) report.issues.push({ reason: 'no inventory items inspected' })
    if (passed.includes('entities') && !entities.size && !objects.size) report.issues.push({ reason: 'no entity spawns inspected' })
    return report
  }
  return { observe, result }
}

// 764/765 carry one registry codec. Since 766, packets supply one ordered
// registry each and a known-pack omission can leave just an entry key.
function configuration (protocol, packets) {
  const registries = []
  const tags = []
  let finished = false
  for (const { name, data } of packets) {
    if (finished) throw new Error('registry packet after finish_configuration')
    if (name === 'finish_configuration') finished = true
    if (name === 'tags') tags.push(...data.tags)
    if (name !== 'registry_data') continue
    if (protocol < 766) {
      if (!data.codec) throw new Error('missing registry codec')
      const codec = nbt.simplify(data.codec)
      if (protocol < 751) {
        const entries = codec.dimension.map((value, id) => ({ key: value.name, id, value }))
        registries.push({ id: 'minecraft:dimension_type', entries })
        continue
      }
      for (const [id, registry] of Object.entries(codec)) {
        if (registry.type !== id) throw new Error('registry type mismatch for ' + id)
        registries.push({ id, entries: registry.value.map(e => ({ key: e.name, id: e.id, value: e.element })) })
      }
    } else {
      registries.push({
        id: data.id,
        entries: data.entries.map((e, id) => ({ key: e.key, id, value: e.value && nbt.simplify(e.value) }))
      })
    }
  }
  if (protocol >= 764 && !finished) throw new Error('missing finish_configuration')
  return { registries, tags }
}

// Dense built-in ID ranges from the vanilla registry reports. Painting,
// banners and horns become synchronized at different boundaries.
function staticTags (protocol) {
  const counts = {
    game_event: protocol >= 776 ? 61 : 60,
    fluid: protocol >= 778 ? 3 : 5,
    point_of_interest_type: protocol >= 771 ? 21 : 20,
    potion: protocol >= 778 ? 48 : protocol >= 766 ? 46 : 43
  }
  if (protocol < 766) counts.banner_pattern = 41
  if (protocol < 767) {
    counts.painting_variant = 30
    counts.enchantment = protocol < 766 ? 39 : 42
  }
  if (protocol < 768) counts.instrument = 8
  return Object.entries(counts).map(([name, count]) => [key(name), new Set(Array.from({ length: count }, (_, i) => i))])
}

export function audit (protocol, { registries, tags }, target) {
  const expected = new Set(added.filter(([since]) => protocol >= since).flatMap(([, names]) => names.split(' ').map(key)))
  const issues = []
  const counts = { registries: registries.length, entries: 0, sounds: 0, items: 0, armor: 0, tagIds: 0 }
  const ids = new Map([...target.ids, ...staticTags(protocol)])
  for (const { id, entries } of registries) {
    const issue = (reason, entry, field, value) => issues.push({ registry: id, entry, field, reason, value })
    if (!expected.delete(id)) issue('unexpected or duplicate registry')
    if (!entries.length && !(protocol === 762 && id.startsWith('minecraft:trim_'))) issue('empty registry')
    const names = new Set()
    const indices = new Set()
    ids.set(id, indices)
    for (const { key: entry, id: index, value } of entries) {
      if (names.has(entry)) issue('duplicate entry', entry)
      names.add(entry)
      if (!Number.isInteger(index) || index < 0 || indices.has(index)) issue('invalid registry ID', entry, 'id', index)
      indices.add(index)
      const list = id === 'minecraft:block_transformer' || id === 'minecraft:dispense_behavior'
      if (!value || typeof value !== 'object' || Array.isArray(value) !== list) {
        issue('missing registry data (decline known packs)', entry)
        continue
      }
      counts.entries++
      function requireFields (obj, prefix, fields) {
        for (const field of fields) {
          if (obj?.[field] == null) issue('missing required field', entry, prefix + field)
        }
      }
      if (id === 'minecraft:dimension_type') {
        for (const [from, to, fields] of dimension) if (protocol >= from && protocol <= to) requireFields(value, '', fields.split(' '))
      }
      if (id === 'minecraft:wolf_sound_variant') {
        if (protocol < 775) requireFields(value, '', wolf)
        else for (const group of ['adult_sounds', 'baby_sounds']) requireFields(value[group], group + '.', wolf)
      }
      if (id === 'minecraft:jukebox_song') requireFields(value, '', ['sound_event', 'length_in_seconds', 'description', 'comparator_output'])
      if (id === 'minecraft:instrument') requireFields(value, '', ['sound_event', 'use_duration', 'range'])
      if (id === 'minecraft:trim_material' && protocol <= 768) {
        requireFields(value, '', ['ingredient', 'item_model_index', 'asset_name'])
        for (const name of Object.keys(value.override_armor_materials ?? {})) {
          counts.armor++
          if (!armor.has(key(name))) issue('unknown armor material', entry, 'override_armor_materials.' + name, name)
        }
      }
      // A named holder must resolve. Inline SoundEvent objects contain resource
      // locations (sound_id) that need no entry in the built-in registry.
      function visit (object, prefix) {
        for (const [field, ref] of Object.entries(object)) {
          const path = prefix + field
          if (ref && typeof ref === 'object') {
            visit(ref, path + '.')
          } else if (field === 'sound' || field === 'sound_event' || field.endsWith('_sound')) {
            counts.sounds++
            if (typeof ref !== 'string' || !target.sounds.has(key(ref))) issue('unknown sound event', entry, path, ref)
          } else if (field === 'ingredient' || field === 'template_item') {
            counts.items++
            if (typeof ref !== 'string' || !target.items.has(key(ref))) issue('unknown item', entry, path, ref)
          }
        }
      }
      visit(value, '')
    }
  }
  for (const registry of expected) issues.push({ registry, reason: 'missing registry' })
  if (protocol >= 764 && !tags.length) issues.push({ reason: 'missing tags' })
  for (const { tagType, tags: group } of tags) {
    const valid = ids.get(tagType)
    if (!valid) {
      issues.push({ registry: tagType, reason: 'tag group for unavailable registry' })
      continue
    }
    for (const { tagName, entries } of group) {
      for (const value of entries) {
        counts.tagIds++
        if (!valid.has(value)) issues.push({ registry: tagType, entry: tagName, reason: 'unknown tag target', value })
      }
    }
  }
  if (protocol >= 764 && !counts.tagIds) issues.push({ reason: 'no tag IDs inspected' })
  return { protocol, counts, issues }
}
