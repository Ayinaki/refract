// The stacks the item sweep sends: every item as it is, and with each component that changes what it is or
// does. `on` picks the items, all of them if it is left out.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { repoRoot } from './paths.js'

const nbt = createRequire(import.meta.url)('prismarine-nbt')
const text = s => nbt.string(s)
const styled = (text, more = {}) => nbt.comp({ text: nbt.string(text), ...more })
const ids = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(repoRoot(), 'data/supplement/pc/26.4.1/items.json'))).map(r => [r.name, r.id]))
const ATTRIBUTES = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'data/supplement/pc/26.4.1/attributes.json'))).map(r => r.name)
const one = (type, data) => [{ type, data }]
const inside = (name, count = 1, components = []) => ({
  itemId: ids[name], itemCount: count, addedComponentCount: components.length, removedComponentCount: 0, components, removeComponents: []
})
const enchantments = list => ({ enchantments: list.map(([id, level]) => ({ id, level })) })
const is = (...names) => name => names.includes(name)
const burst = { shape: 'star', colors: [11743532, 15435844], fadeColors: [2651799], hasTrail: true, hasTwinkle: false }

/** Enchantments by number, as the server's registry in the capture has them. */
const [EFFICIENCY, LUNGE, MENDING, SHARPNESS, UNBREAKING, DENSITY] = [8, 21, 23, 33, 40, 6]

export const CASES = {
  plain: { components: () => [] },
  // What any item can have.
  name: { components: () => one('custom_name', styled('Old friend', { color: nbt.string('gold'), italic: nbt.byte(0) })) },
  lore: { components: () => one('lore', [text('First line'), styled('Second line', { color: nbt.string('red') })]) },
  enchanted: { components: () => one('enchantments', enchantments([[SHARPNESS, 5], [EFFICIENCY, 3], [UNBREAKING, 2], [MENDING, 1]])) },
  'newer enchantments': { components: () => one('enchantments', enchantments([[DENSITY, 4], [LUNGE, 2]])) },
  unbreakable: { components: () => one('unbreakable') },
  modifiers: {
    components: () => one('attribute_modifiers', [
      { typeId: 3, name: 'refract:strong', value: 3, operation: 'add', slot: 'main_hand', display: { type: 'default' } },
      { typeId: 26, name: 'refract:fast', value: 0.25, operation: 'multiply_base', slot: 'any', display: { type: 'default' } }
    ])
  },
  'model number': { components: () => one('custom_model_data', { floats: [7], flags: [], strings: [], colors: [] }) },
  'model strings': { components: () => one('custom_model_data', { floats: [], flags: [true], strings: ['red'], colors: [255] }) },
  model: { components: () => one('item_model', 'minecraft:diamond') },
  'own data': { components: () => one('custom_data', nbt.comp({ plugin: nbt.comp({ id: nbt.string('sword_1'), level: nbt.int(3), ids: nbt.list({ type: 'int', value: [1, 2] }) }) })) },
  'item name': { components: () => one('item_name', styled('Ruby')) },
  glint: { components: () => one('enchantment_glint_override', true) },
  'stack size': { components: () => one('max_stack_size', 7) },
  hidden: { components: () => [...one('tooltip_display', { splitLines: true, hideTooltip: false, hiddenComponents: [13, 4] }), ...one('enchantments', enchantments([[SHARPNESS, 1]])), ...one('unbreakable')] },
  'repair cost': { components: () => one('repair_cost', 3) },
  'can break': {
    components: () => one('can_break', { predicates: [{ blockSet: { blockIds: [1, 9] }, properties: undefined, nbt: undefined, components: { exactMatchers: [], partialMatchers: [] } }] })
  },
  everything: {
    components: () => [
      ...one('custom_name', text('Excalibur')), ...one('lore', [text('Forged in fire')]), ...one('unbreakable'),
      ...one('enchantments', enchantments([[SHARPNESS, 5]])), ...one('custom_data', nbt.comp({ id: nbt.string('x') }))
    ]
  },
  // What only some have.
  worn: { on: (_, f) => f.wears, components: (_, f) => [one('damage', 1), one('damage', Math.floor(f.wears * 0.9)), one('damage', f.wears - 1)] },
  potion: {
    on: is('potion', 'splash_potion', 'lingering_potion', 'tipped_arrow'),
    components: () => Array.from({ length: 48 }, (_, potionId) => one('potion_contents', { potionId, customColor: undefined, customEffects: [], customName: undefined }))
  },
  'own potion': {
    on: is('potion', 'splash_potion', 'lingering_potion', 'tipped_arrow'),
    components: () => one('potion_contents', {
      potionId: undefined, customColor: 0x336699, customName: undefined,
      customEffects: [{ id: 0, details: { amplifier: 2, duration: 600, ambient: false, showParticles: true, showIcon: true, hiddenEffect: undefined } }]
    })
  },
  'stored enchantments': { on: is('enchanted_book'), components: () => Array.from({ length: 43 }, (_, id) => one('stored_enchantments', enchantments([[id, 1]]))) },
  'banner patterns': {
    on: n => n.endsWith('_banner') || n === 'shield',
    components: () => one('banner_patterns', { layers: [{ pattern: { patternId: 5 }, colorId: 14 }, { pattern: { patternId: 21 }, colorId: 0 }, { pattern: { patternId: 26 }, colorId: 4 }] })
  },
  'base color': { on: is('shield'), components: () => one('base_color', 'lime') },
  trim: { on: (_, f) => f.slot && ['head', 'chest', 'legs', 'feet'].includes(f.slot) && f.wears, components: () => [0, 10].map(materialId => one('trim', { material: { materialId }, pattern: { patternId: 3 } })) },
  dyed: { on: n => /^leather_|^wolf_armor$/.test(n), components: () => one('dyed_color', 0x3366CC) },
  'bundle contents': {
    on: n => /(^|_)bundle$/.test(n),
    components: () => one('bundle_contents', { contents: [inside('stone', 5), inside('copper_sword'), inside('leaf_litter', 2, one('custom_name', text('Leaves')))] })
  },
  container: {
    on: n => /shulker_box$|^chest$|^barrel$|_shelf$|^decorated_pot$/.test(n),
    components: () => one('container', { contents: [inside('stone', 5), undefined, inside('copper_sword'), inside('diamond_sword', 1, one('enchantments', enchantments([[SHARPNESS, 5]])))] })
  },
  'each modifier': {
    on: is('stick'),
    components: () => ATTRIBUTES.map((name, typeId) => one('attribute_modifiers', [{ typeId, name: `refract:${name}`, value: 2, operation: 'add', slot: 'main_hand', display: { type: 'default' } }]))
  },
  // Every item there is, 27 to a box. A box doesn't go in a box.
  'in a box': {
    on: is('shulker_box'),
    components: () => {
      const names = Object.keys(ids).filter(n => n !== 'air' && !n.endsWith('shulker_box'))
      return Array.from({ length: Math.ceil(names.length / 27) }, (_, i) => one('container', { contents: names.slice(i * 27, i * 27 + 27).map(n => inside(n)) }))
    }
  },
  book: { on: is('writable_book'), components: () => one('writable_book_content', { pages: [{ content: 'Page one\nsecond line' }, { content: 'Page two' }] }) },
  'signed book': {
    on: is('written_book'),
    components: () => one('written_book_content', {
      rawTitle: 'A title', filteredTitle: undefined, author: 'Somebody', generation: 1, resolved: true,
      pages: [{ content: text('Plain page') }, { content: styled('Red page', { color: nbt.string('red'), bold: nbt.byte(1) }) }]
    })
  },
  rocket: { on: is('firework_rocket'), components: () => one('fireworks', { flightDuration: 3, explosions: [burst, { ...burst, shape: 'creeper', hasTwinkle: true }] }) },
  star: { on: is('firework_star'), components: () => one('firework_explosion', burst) },
  horn: { on: is('goat_horn'), components: () => Array.from({ length: 8 }, (_, instrumentId) => one('instrument', { instrumentId })) },
  head: {
    on: is('player_head'),
    components: () => [
      one('profile', { type: 'partial', name: 'Notch', uuid: undefined, properties: [], skinPatch: {} }),
      one('profile', {
        type: 'complete', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch', skinPatch: {},
        properties: [{ name: 'textures', value: 'eyJ0ZXh0dXJlcyI6e319', signature: undefined }]
      })
    ]
  },
  map: { on: n => /_map$/.test(n), components: () => one('map_id', 7) },
  lodestone: { on: is('compass'), components: () => one('lodestone_tracker', { globalPosition: { dimensionName: 'minecraft:overworld', location: { x: 100, y: 64, z: -200 } }, tracked: true }) },
  stew: { on: is('suspicious_stew'), components: () => one('suspicious_stew_effects', { effects: [{ effect: 15, duration: 100 }] }) },
  charged: { on: is('crossbow'), components: () => one('charged_projectiles', { projectiles: [inside('arrow')] }) },
  pot: { on: is('decorated_pot'), components: () => one('pot_decorations', { back: inside('angler_pottery_sherd'), left: inside('brick'), right: inside('flow_pottery_sherd'), front: inside('brick') }) },
  ominous: { on: is('ominous_bottle'), components: () => one('ominous_bottle_amplifier', 3) },
  caught: { on: n => /^(pufferfish|salmon|cod|tropical_fish|axolotl|tadpole)_bucket$/.test(n), components: () => one('bucket_entity_data', nbt.comp({ Health: nbt.float(3) })) },
  spawner: { on: is('spawner'), components: () => one('block_entity_data', { type: 9, data: nbt.comp({ SpawnData: nbt.comp({ entity: nbt.comp({ id: nbt.string('minecraft:pig') }) }) }) }) },
  honey: { on: is('beehive', 'bee_nest'), components: () => one('block_state', { properties: [{ name: 'honey_level', value: '5' }] }) }
}
