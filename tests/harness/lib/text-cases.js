// Texts to ask a game about: each has one part that some version of the game doesn't read. `tools/texts/ask.mjs` asks
// the games, and `strict-text.js` has to give the same answers.

/** A number of a certain NBT type, or a list of ints. Plain numbers are ints, and booleans bytes. */
export class Typed {
  constructor (type, value) { this.type = type; this.value = value }
}
const float = value => new Typed('float', value)
const double = value => new Typed('double', value)
const byte = value => new Typed('byte', value)
const ints = (...value) => new Typed('intArray', value)

const IDS = { end: 0, byte: 1, short: 2, int: 3, long: 4, float: 5, double: 6, byteArray: 7, string: 8, list: 9, compound: 10, intArray: 11, longArray: 12 }
const typeOf = v => v instanceof Typed ? v.type : typeof v === 'string' ? 'string' : typeof v === 'boolean' ? 'byte' : typeof v === 'number' ? 'int' : Array.isArray(v) ? 'list' : 'compound'

/** `value` as `{ type, value }`, the form minecraft-protocol has NBT in. */
export function tag (value) {
  const type = typeOf(value)
  if (type === 'byte' && typeof value === 'boolean') return { type, value: value ? 1 : 0 }
  if (type === 'list') {
    const items = value.map(tag)
    const kinds = new Set(items.map(i => i.type))
    if (!items.length) return { type, value: { type: 'end', value: [] } }
    if (kinds.size === 1) return { type, value: { type: items[0].type, value: items.map(i => i.value) } }
    // A list of several kinds: the ones that aren't compounds stand in one of their own.
    return { type, value: { type: 'compound', value: items.map(i => i.type === 'compound' ? i.value : { '': i }) } }
  }
  if (type === 'compound') return { type, value: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tag(v)])) }
  return { type, value: value instanceof Typed ? value.value : value }
}

const number = (size, write) => v => { const b = Buffer.alloc(size); b[write](v); return b }
const string = s => { const b = Buffer.from(s); return Buffer.concat([number(2, 'writeUInt16BE')(b.length), b]) }
const BODY = {
  byte: number(1, 'writeInt8'),
  int: number(4, 'writeInt32BE'),
  float: number(4, 'writeFloatBE'),
  double: number(8, 'writeDoubleBE'),
  string,
  intArray: v => Buffer.concat([BODY.int(v.length), ...v.map(BODY.int)]),
  list: v => Buffer.concat([Buffer.from([IDS[v.type]]), BODY.int(v.value.length), ...v.value.map(x => BODY[v.type](x))]),
  compound: v => Buffer.concat([...Object.entries(v).flatMap(([k, x]) => [Buffer.from([IDS[x.type]]), string(k), BODY[x.type](x.value)]), Buffer.from([0])])
}

/** `value` as the bytes of a text on the network from 1.20.3 on. */
export function bytes (value) {
  const t = tag(value)
  return Buffer.concat([Buffer.from([IDS[t.type]]), BODY[t.type](t.value)])
}

const plain = v => v instanceof Typed ? v.value : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v
const TEXTS = new Set(['minecraft:custom_name', 'minecraft:item_name'])

/** `value` as 1.21.4 and older write it: other names for the events, and an item's texts as JSON. */
export function oldForm (value) {
  if (value instanceof Typed || !value || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(oldForm)
  const json = v => JSON.stringify(plain(oldForm(v)))
  const out = {}
  for (const [k, v] of Object.entries(value)) {
    if (k === 'click_event') {
      const { action, ...rest } = v
      out.clickEvent = { action, ...Object.keys(rest).length ? { value: String(Object.values(rest)[0]) } : {} }
    } else if (k === 'hover_event') {
      const { action, value: text, ...rest } = v
      const contents = action === 'show_text' ? oldForm(text) : action === 'show_entity' ? { ...rest.id && { type: rest.id }, ...rest.uuid && { id: rest.uuid }, ...rest.name && { name: oldForm(rest.name) } } : { ...rest }
      if (rest.components) contents.components = Object.fromEntries(Object.entries(rest.components).map(([n, c]) => [n, TEXTS.has(n) ? json(c) : n === 'minecraft:lore' ? c.map(json) : n === 'minecraft:written_book_content' ? { ...c, pages: c.pages.map(p => ({ raw: json(p.raw) })) } : c]))
      out.hoverEvent = { action, contents }
    } else out[k] = oldForm(v)
  }
  return out
}

const entity = id => ({ text: 'a', hover_event: { action: 'show_entity', id, uuid: ints(1, 2, 3, 4), name: 'n' } })
const item = (id, components, count = 1) => ({ text: 'a', hover_event: { action: 'show_item', id, count, ...components && { components: Object.fromEntries(Object.entries(components).map(([k, v]) => [`minecraft:${k}`, v])) } } })
const click = (action, rest) => ({ text: 'a', click_event: { action, ...rest } })
const stone = (id, count = 1) => ({ id: `minecraft:${id}`, count })

/** One component of an item each, as 26.4.1 writes them. */
export const COMPONENTS = {
  custom_name: { text: 'Stabby', color: 'red' }, item_name: { text: 'N' }, lore: ['a', { text: 'b', italic: false }], damage: 5, max_damage: 9, repair_cost: 3, unbreakable: {},
  enchantments: { 'minecraft:sharpness': 5 }, stored_enchantments: { 'minecraft:mending': 1 }, custom_data: { a: 1 }, custom_model_data: { floats: [float(1)], strings: ['a'] }, rarity: 'epic',
  enchantment_glint_override: true, dyed_color: 255, max_stack_size: 16, attribute_modifiers: [{ type: 'minecraft:attack_damage', id: 'minecraft:x', amount: double(5), operation: 'add_value', slot: 'mainhand' }],
  trim: { material: 'minecraft:gold', pattern: 'minecraft:coast' }, potion_contents: { potion: 'minecraft:swiftness' }, bundle_contents: [stone('stone', 2)], container: [{ slot: 0, item: stone('stone', 2) }],
  charged_projectiles: [stone('arrow')], written_book_content: { title: 't', author: 'a', pages: [{ raw: 'x' }] }, writable_book_content: { pages: ['x'] }, fireworks: { flight_duration: byte(1), explosions: [{ shape: 'star', colors: ints(1) }] },
  firework_explosion: { shape: 'star', colors: ints(1) }, instrument: 'minecraft:ponder_goat_horn', jukebox_playable: 'minecraft:cat', map_id: 3, profile: { name: 'Steve' }, banner_patterns: [{ pattern: 'minecraft:cross', color: 'red' }], base_color: 'red',
  tooltip_display: { hidden_components: ['minecraft:damage'] }, tooltip_style: 'minecraft:a', item_model: 'minecraft:stone', food: { nutrition: 1, saturation: float(1) }, consumable: {}, use_cooldown: { seconds: float(1) }, use_remainder: { id: 'minecraft:stone' }, weapon: {}, equippable: { slot: 'head' },
  suspicious_stew_effects: [{ id: 'minecraft:speed' }], ominous_bottle_amplifier: 2, can_break: [{ blocks: 'minecraft:stone' }], block_state: { axis: 'x' }, entity_data: { id: 'minecraft:cow' }, bucket_entity_data: { Age: 1 }, block_entity_data: { id: 'minecraft:chest' }, bees: [], lock: {}, container_loot: { loot_table: 'minecraft:a' },
  lodestone_tracker: { tracked: true }, note_block_sound: 'minecraft:a', pot_decorations: ['minecraft:brick'], recipes: ['minecraft:a'], map_decorations: {}, intangible_projectile: {}, creative_slot_lock: {}, death_protection: {}, glider: {}, tool: { rules: [] }, damage_resistant: { types: '#minecraft:is_fire' }, enchantable: { value: 1 }, repairable: { items: 'minecraft:stone' },
  break_sound: 'minecraft:entity.item.break', provides_trim_material: 'minecraft:gold', provides_banner_patterns: '#minecraft:pattern_item/globe', blocks_attacks: {}, debug_stick_state: {}, potion_duration_scale: float(1), 'wolf/variant': 'minecraft:pale', dye: 'red', 'horse/variant': 'white'
}

/** Name and text, in the form 1.21.5 and later write it. */
export const CASES = [
  ['cow', entity('minecraft:cow')], ['bogged', entity('minecraft:bogged')], ['parched', entity('minecraft:parched')], ['no such entity', entity('minecraft:none_such')], ['an entity without a UUID', { text: 'a', hover_event: { action: 'show_entity', id: 'minecraft:cow' } }],
  ['plain item', item('minecraft:diamond_sword')], ['mace', item('minecraft:mace')], ['netherite_spear', item('minecraft:netherite_spear')], ['no such item', item('minecraft:none_such')],
  ['unknown component', item('minecraft:stone', { none_such: 1 })], ['count 0', item('minecraft:stone', null, 0)], ['count 100', item('minecraft:stone', null, 100)],
  ['a component taken away', { text: 'a', hover_event: { action: 'show_item', id: 'minecraft:stone', count: 1, components: { '!minecraft:lore': {} } } }],
  ['lunge', item('minecraft:stone', { enchantments: { 'minecraft:lunge': 1 } })], ['wind_burst', item('minecraft:stone', { enchantments: { 'minecraft:wind_burst': 1 } })],
  ['level 0', item('minecraft:stone', { enchantments: { 'minecraft:mending': 0 } })], ['level 300', item('minecraft:stone', { enchantments: { 'minecraft:mending': 300 } })],
  ['resin trim', item('minecraft:stone', { trim: { material: 'minecraft:resin', pattern: 'minecraft:bolt' } })], ['wind_charged', item('minecraft:potion', { potion_contents: { potion: 'minecraft:wind_charged' } })],
  ['a mace in a box', item('minecraft:stone', { container: [{ slot: 0, item: stone('mace') }] })], ['a spear in a bundle', item('minecraft:stone', { bundle_contents: [stone('iron_spear')] })],
  ['a name with a bad color', item('minecraft:stone', { custom_name: { text: 'a', color: 'none_such' } })], ['lore of a new entity', item('minecraft:stone', { lore: [entity('minecraft:parched')] })],
  ['show_dialog', click('show_dialog', { dialog: 'minecraft:server_links' })], ['custom', click('custom', { id: 'a:b' })], ['no such click', click('none_such', { value: 'x' })], ['no such hover', { text: 'a', hover_event: { action: 'none_such', value: 'x' } }],
  ['open_url', click('open_url', { url: 'https://a.b' })], ['bad url', click('open_url', { url: 'a b' })], ['ftp url', click('open_url', { url: 'ftp://a.b' })], ['open_file', click('open_file', { path: 'a' })],
  ['run_command', click('run_command', { command: '/a' })], ['a command with a section sign', click('run_command', { command: 'a§b' })], ['suggest_command', click('suggest_command', { command: '/a' })], ['copy_to_clipboard', click('copy_to_clipboard', { value: 'a' })],
  ['change_page', click('change_page', { page: 2 })], ['page 0', click('change_page', { page: 0 })], ['a click without a value', click('run_command', {})],
  ['sprite', { object: 'atlas', sprite: 'item/porkchop' }], ['typed sprite', { type: 'object', object: 'atlas', atlas: 'minecraft:items', sprite: 'item/porkchop' }], ['head', { object: 'player', player: { name: 'Steve' } }], ['sprite with fallback', { object: 'atlas', sprite: 'item/porkchop', fallback: 'p' }], ['sprite in extra', { text: 'a', extra: [{ object: 'atlas', sprite: 'item/porkchop' }] }], ['no such object', { object: 'none_such', sprite: 'a' }],
  // As the server itself writes them.
  ['sprite alone', { sprite: 'item/porkchop' }], ['sprite of an atlas', { atlas: 'minecraft:items', sprite: 'item/porkchop', fallback: 'p' }], ['head alone', { player: { name: 'Steve' } }], ['head by name', { player: 'Steve', hat: false, color: 'red' }], ['a sprite without its name', { atlas: 'minecraft:items' }],
  ['a string', 'a'], ['no contents', { color: 'red' }], ['nothing', {}], ['empty list', []], ['list', ['a', { text: 'b' }]], ['strings', ['a', 'b']], ['a number in a list', ['a', 1]], ['number', 1], ['empty extra', { text: 'a', extra: [] }], ['a string in extra', { text: 'a', extra: ['b', { text: 'c' }] }],
  ['no such keybind', { keybind: 'key.none_such' }], ['no such font', { text: 'a', font: 'minecraft:none_such' }], ['bad font', { text: 'a', font: 'No Such' }], ['shadow number', { text: 'a', shadow_color: -1 }], ['shadow list', { text: 'a', shadow_color: [float(1), float(1), float(1), float(1)] }], ['short shadow list', { text: 'a', shadow_color: [float(1)] }],
  ['unknown key', { text: 'a', none_such: true }], ['no such color', { text: 'a', color: 'none_such' }], ['hex color', { text: 'a', color: '#ff00ff' }], ['long hex', { text: 'a', color: '#ff00ffff' }], ['bad hex', { text: 'a', color: '#gg0000' }], ['a color as a number', { text: 'a', color: 1 }], ['number for bold', { text: 'a', bold: 2 }], ['word for bold', { text: 'a', bold: 'yes' }],
  ['arguments', { translate: 'a', with: [1, 'b', { text: 'c' }] }], ['number arguments', { translate: 'a', with: [1, 2] }], ['no arguments', { translate: 'a', with: [] }], ['a bad argument', { translate: 'a', with: [{ none: 'b' }] }], ['fallback', { translate: 'none.such', fallback: 'f' }], ['a component for a fallback', { translate: 'none.such', fallback: { text: 'f' } }], ['a key as a number', { translate: 1 }],
  ['a hover in a hover', { text: 'a', hover_event: { action: 'show_text', value: { text: 'b', hover_event: { action: 'show_entity', id: 'minecraft:none_such', uuid: ints(1, 2, 3, 4) } } } }],
  ['nbt', { nbt: 'a', storage: 'a:b' }], ['nbt of nothing', { nbt: 'a' }], ['selector', { selector: '@a' }], ['score', { score: { name: 'a', objective: 'b' } }], ['half a score', { score: { name: 'a' } }], ['a type that is not the contents', { type: 'text', translate: 'a' }], ['no such type', { type: 'none_such', text: 'a' }],
  ['insertion', { text: 'a', insertion: 'b' }], ['a number for an insertion', { text: 'a', insertion: 1 }],
  ...Object.entries(COMPONENTS).map(([k, v]) => [k, item('minecraft:diamond_sword', { [k]: v })])
]
