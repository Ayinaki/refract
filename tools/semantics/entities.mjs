// The synched data of every entity type, by version: which field is at which index, and its type.
//
// From 1.14.4 on the names are the game's own, shortened. The older jars have none, so their
// classes are matched with the next version's by the entity types that have them, and their
// fields by order and type; the few that don't match by themselves are in OLD_FIELDS.

const SERIALIZERS = {
  107: 'byte int float string component item_stack boolean rotations block_pos optional_block_pos direction optional_uuid optional_block_state compound_tag'.split(' '),
  393: 'byte int float string component optional_component item_stack boolean rotations block_pos optional_block_pos direction optional_uuid optional_block_state compound_tag particle'.split(' '),
  477: 'byte int float string component optional_component item_stack boolean rotations block_pos optional_block_pos direction optional_uuid optional_block_state compound_tag particle villager_data optional_unsigned_int pose'.split(' ')
}
const NAMED = 498

// Entity names before 1.13, and before 1.11, where they are the registry's of today.
const OLD_TYPES = {
  commandblock_minecart: 'command_block_minecart', ender_crystal: 'end_crystal', evocation_fangs: 'evoker_fangs', evocation_illager: 'evoker',
  eye_of_ender_signal: 'eye_of_ender', fireworks_rocket: 'firework_rocket', illusion_illager: 'illusioner', villager_golem: 'iron_golem',
  vindication_illager: 'vindicator', xp_bottle: 'experience_bottle', xp_orb: 'experience_orb', snowman: 'snow_golem',
  EntityHorse: 'horse', EyeOfEnderSignal: 'eye_of_ender', FallingSand: 'falling_block', FireworksRocketEntity: 'firework_rocket', LavaSlime: 'magma_cube',
  MinecartRideable: 'minecart', MinecartChest: 'chest_minecart', MinecartCommandBlock: 'command_block_minecart', MinecartFurnace: 'furnace_minecart',
  MinecartHopper: 'hopper_minecart', MinecartSpawner: 'spawner_minecart', MinecartTNT: 'tnt_minecart', MushroomCow: 'mooshroom', Ozelot: 'ocelot',
  PigZombie: 'zombie_pigman', PrimedTnt: 'tnt', SnowMan: 'snow_golem', ThrownEgg: 'egg', ThrownEnderpearl: 'ender_pearl', ThrownExpBottle: 'experience_bottle',
  ThrownPotion: 'potion', VillagerGolem: 'iron_golem', WitherBoss: 'wither', XPOrb: 'experience_orb', EnderCrystal: 'end_crystal', Mob: null, Monster: null
}
const oldType = n => OLD_TYPES[n] !== undefined ? OLD_TYPES[n] : n.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase()

// Boxes a constructor doesn't set with two constants: a multiple of another one, or a method that
// also runs when the entity's kind changes. The rest without a box have the base class's.
const OLD_BOXES = {
  // Twice its radius, which is 3 for a lingering potion's.
  area_effect_cloud: () => [6, 0.5],
  // 1.13 hands a fireball's to the class above in the call to its constructor.
  dragon_fireball: () => [1, 1],
  fireball: () => [1, 1],
  small_fireball: () => [0.3125, 0.3125],
  wither_skull: () => [0.3125, 0.3125],
  // Never in the old jars' registers.
  fishing_bobber: () => [0.25, 0.25],
  elder_guardian: () => [1.9975, 1.9975],
  giant: () => [3.6, 10.8],
  magma_cube: () => [0.51, 0.51],
  skeleton: p => [0.6, p < 107 ? 1.95 : 1.99],
  slime: () => [0.51, 0.51]
}
const BASE_BOX = [0.6, 1.8]

/**
 * The hit box of every entity type of a version before 1.14, as `{ type: 'width height' }`, from
 * the classes' boxes and the class of each type. A slime's is that of size 1, and lightning has the
 * base class's.
 */
export function oldBoxes (protocol, boxes, old) {
  const out = {}
  for (const [name, c] of Object.entries(old)) {
    const type = oldType(name)
    if (type) out[type] = (OLD_BOXES[type]?.(protocol) ?? boxes[c] ?? BASE_BOX).join(' ')
  }
  out.fishing_bobber = OLD_BOXES.fishing_bobber().join(' ')
  out.lightning_bolt = out.player = BASE_BOX.join(' ')
  return out
}

const short = field => field.toLowerCase().replace(/^data_/, '').replace(/_id$/, '').replace(/^id_/, '')
// `block_state` was the optional one until 1.19.4 added one that isn't.
const serializer = (name, protocol) => {
  const n = name.toLowerCase()
  return protocol < 762 && n === 'block_state' ? 'optional_block_state' : n
}

// Types the register doesn't make itself.
const BY_HAND = { player: /\/(ServerPlayer|Player)$/, mannequin: /\/Mannequin$/, fishing_bobber: /\/FishingHook$/, lightning_bolt: /\/LightningBolt$/ }
const RENAMED = { fishing_hook: 'fishing_bobber' }

/**
 * `{ serializers: { protocol: [name] }, types: { protocol: { type: [[class, [[field, serializer]]]] } } }`
 * from the raw facts, newest first so that old versions can take names from newer ones.
 */
export function entityData (sources, readRaw, readOld, problems) {
  const out = new Map()
  let newer = null
  for (const s of [...sources].reverse()) {
    const p = s.protocol
    const raw = readRaw(p)
    if (p === 47) { out.set(p, watched(raw, readOld(p))); continue }
    if (p < 393) raw.entities = Object.fromEntries(Object.entries(readOld(p)).map(([n, c]) => [oldType(n), c]).filter(([n]) => n))
    const byId = new Map(raw.classes.map(c => [c.id, c]))
    const byName = new Map(raw.classes.map(c => [c.class, c]))
    let list = raw.serializers.map(n => serializer(n, p))
    if (p < NAMED) list = SERIALIZERS[Object.keys(SERIALIZERS).filter(k => k <= p).at(-1)].slice(0, raw.serializers.length)
    const number = new Map(raw.serializers.map((n, i) => [n, i]))
    const chain = c => {
      const up = []
      for (; c; c = byId.get(c.parent)) if (c.data) up.unshift(c)
      return up
    }
    const types = new Map()
    for (const [type, name] of Object.entries(raw.entities)) types.set(RENAMED[type] ?? type, chain(byName.get(name)))
    if (p >= NAMED) {
      for (const [type, pattern] of Object.entries(BY_HAND)) {
        if (types.has(type)) continue
        const c = raw.classes.filter(c => pattern.test(c.class)).sort((a, b) => chain(b).length - chain(a).length)[0]
        if (c) types.set(type, chain(c))
      }
    }
    const names = p >= NAMED ? null : nameClasses(types, newer, problems, p)
    const made = {}
    for (const [type, classes] of types) {
      made[type] = classes.map(c => {
        const known = names?.get(c.id)
        const cls = known?.name ?? c.class.split('/').at(-1)
        return [cls, c.data.map((d, i) => [known ? known.fields[i] : short(d.field), list[number.get(d.serializer)]])]
      })
    }
    // A player isn't registered with a class in the old jars: it is the living entity no other type is.
    if (p < NAMED && newer.types.player) {
      const above = new Set([...types.values()].flat().map(c => c.id))
      const wanted = newer.types.player.at(-1)[1].map(f => f[1]).join()
      const living = [...types.values()].find(cs => cs.length > 1 && names.get(cs[1].id)?.name === 'LivingEntity')?.[1]
      const c = raw.classes.find(c => c.data && c.parent === living?.id && !above.has(c.id) && c.data.length > 3 && wanted.startsWith(c.data.map(d => list[number.get(d.serializer)]).join()))
      if (c) made.player = [...made.zombie.slice(0, 2), [newer.types.player.at(-1)[0], c.data.map((d, i) => [newer.types.player.at(-1)[1][i][0], list[number.get(d.serializer)]])]]
      else problems.push(`${p}: no class for the player`)
    }
    newer = { protocol: p, serializers: list, types: made }
    out.set(p, newer)
  }
  return new Map([...out].reverse())

  function nameClasses (types, newer, problems, p) {
    const votes = new Map()
    for (const [type, classes] of types) {
      const theirs = newer.types[type]
      if (!theirs) continue
      classes.forEach((c, i) => {
        // From the root while the depth is the same, and the leaf by its type.
        const there = classes.length === theirs.length ? theirs[i] : i === classes.length - 1 ? theirs.at(-1) : null
        if (!there) return
        if (!votes.has(c.id)) votes.set(c.id, new Map())
        const v = votes.get(c.id)
        v.set(there[0], { n: (v.get(there[0])?.n ?? 0) + 1, there })
      })
    }
    const out = new Map()
    for (const [type, classes] of types) {
      for (const c of classes) {
        if (out.has(c.id)) continue
        const best = [...votes.get(c.id) ?? []].sort((a, b) => b[1].n - a[1].n)[0]
        const mine = c.data.map(d => d.serializer)
        const known = OLD_FIELDS.find(([from, to, at, , fields]) => p >= from && p <= to && (at === type || at === best?.[0]) && fields.split(' ').length === mine.length &&
          (at === type || !classes.some(o => o !== c && out.get(o.id)?.name === at)))
        if (known) { out.set(c.id, { name: known[3], fields: known[4].split(' ') }); continue }
        const fields = best?.[1].there[1]
        const number = c.data.length
        if (!fields || fields.length !== number || fields.some((f, i) => f[1] !== serializerOf(p, mine[i]))) {
          problems.push(`${p} ${best?.[0] ?? '?'} (${type}): has ${c.data.map(d => serializerOf(p, d.serializer))}, newer ${fields?.map(f => f.join(':'))}`)
          out.set(c.id, { name: best?.[0] ?? type, fields: c.data.map((_, i) => `field_${i}`) })
        } else out.set(c.id, { name: best[0], fields: fields.map(f => f[0]) })
      }
    }
    return out
  }

  function serializerOf (p, name) {
    const raw = readRaw(p).serializers
    return SERIALIZERS[Object.keys(SERIALIZERS).filter(k => k <= p).at(-1)][raw.indexOf(name)]
  }
}

// 1.8 numbers the values itself, with gaps, and tells their types apart by the value.
const TYPES_47 = 'byte short int float string item_stack block_pos rotations'.split(' ')
const VALUE_47 = { Byte: 'byte', Short: 'short', Integer: 'int', Float: 'float' }
// The class (named as the later versions') and the fields of what each entity adds, by a type that
// has the class last. The names are those of the same data later on; one that says something else
// than its later form is named apart (the grouped flags of 1.8).
const FIELDS_47 = {
  '*': ['Entity', { 0: 'shared_flags', 1: 'air_supply', 2: 'custom_name', 3: 'custom_name_visible', 4: 'silent' }],
  '*living': ['LivingEntity', { 6: 'health', 7: 'effect_color', 8: 'effect_ambience', 9: 'arrow_count' }],
  '*mob': ['Mob', { 15: 'mob_flags' }],
  '*ageable': ['AgeableMob', { 12: 'age' }],
  '*tamable': ['TamableAnimal', { 16: 'flags', 17: 'owner_name' }],
  player: ['Player', { 10: 'player_mode_customisation', 16: 'hidden_cape', 17: 'player_absorption', 18: 'score' }],
  bat: ['Bat', { 16: 'flags' }],
  horse: ['Horse', { 16: 'horse_flags', 19: 'horse_type', 20: 'type_variant', 21: 'owner_name', 22: 'armor_type' }],
  ocelot: ['Ocelot', { 18: 'cat_type' }],
  pig: ['Pig', { 16: 'saddle' }],
  rabbit: ['Rabbit', { 18: 'type' }],
  sheep: ['Sheep', { 16: 'wool' }],
  iron_golem: ['IronGolem', { 16: 'flags' }],
  wolf: ['Wolf', { 18: 'data_health', 19: 'interested', 20: 'collar_color' }],
  end_crystal: ['EndCrystal', { 8: 'crystal_health' }],
  wither: ['WitherBoss', { 17: 'target_a', 18: 'target_b', 19: 'target_c', 20: 'inv' }],
  armor_stand: ['ArmorStand', { 10: 'client_flags', 11: 'head_pose', 12: 'body_pose', 13: 'left_arm_pose', 14: 'right_arm_pose', 15: 'left_leg_pose', 16: 'right_leg_pose' }],
  item_frame: ['ItemFrame', { 8: 'item', 9: 'rotation' }],
  boat: ['Boat', { 17: 'hurt', 18: 'hurtdir', 19: 'damage' }],
  item: ['ItemEntity', { 10: 'item' }],
  minecart: ['AbstractMinecart', { 17: 'hurt', 18: 'hurtdir', 19: 'damage', 20: 'display_block', 21: 'display_offset', 22: 'custom_display' }],
  command_block_minecart: ['MinecartCommandBlock', { 23: 'command_name', 24: 'last_output' }],
  furnace_minecart: ['MinecartFurnace', { 16: 'fuel' }],
  blaze: ['Blaze', { 16: 'flags' }],
  creeper: ['Creeper', { 16: 'swell_dir', 17: 'is_powered', 18: 'is_ignited' }],
  enderman: ['EnderMan', { 16: 'carry_state', 17: 'carry_data', 18: 'creepy' }],
  ghast: ['Ghast', { 16: 'is_charging' }],
  guardian: ['Guardian', { 16: 'guardian_flags', 17: 'attack_target' }],
  skeleton: ['Skeleton', { 13: 'skeleton_type' }],
  slime: ['Slime', { 16: 'size' }],
  spider: ['Spider', { 16: 'flags' }],
  witch: ['Witch', { 21: 'using_item' }],
  zombie: ['Zombie', { 12: 'baby', 13: 'zombie_villager', 14: 'converting' }],
  villager: ['Villager', { 16: 'profession' }],
  arrow: ['AbstractArrow', { 16: 'flags' }],
  firework_rocket: ['FireworkRocketEntity', { 8: 'fireworks_item' }],
  wither_skull: ['WitherSkull', { 10: 'dangerous' }]
}

// `types` as the later versions have them, with the number of each value after its serializer.
function watched (raw, old) {
  const byId = new Map(raw.classes.map(c => [c.id, c]))
  const chain = id => {
    const up = []
    for (let c = byId.get(id); c; c = byId.get(c.parent)) if (c.watched) up.unshift(c)
    return up
  }
  const all = new Map(Object.entries(old).map(([n, c]) => [oldType(n), chain(c)]).filter(([n]) => n))
  // The player can't be made by name: it is the living entity that isn't above any type.
  const above = new Set([...all.values()].flat().map(c => c.id))
  const living = raw.classes.find(c => c.watched?.some(w => w[0] === 6))
  all.set('player', chain(raw.classes.find(c => c.watched && c.parent === living.id && !above.has(c.id)).id))
  const types = {}
  for (const [type, classes] of all) {
    types[type] = classes.map(c => {
      const numbers = c.watched.map(w => w[0]).join()
      const own = Object.keys(FIELDS_47).find(k => all.get(k)?.at(-1) === c) ?? Object.keys(FIELDS_47).find(k => k[0] === '*' && Object.keys(FIELDS_47[k][1]).join() === numbers)
      const [name, fields] = FIELDS_47[own] ?? []
      if (!fields || Object.keys(fields).join() !== numbers) throw new Error(`47 ${type}: ${numbers} of ${c.id} has no names`)
      return [name, c.watched.map(([n, value]) => [fields[n], valueType(n, value), n])]
    })
  }
  return { protocol: 47, serializers: TYPES_47, types }
}

function valueType (n, value) {
  if (value.startsWith('type ')) return TYPES_47[Number(value.slice(5))]
  const boxed = /java\/lang\/(Byte|Short|Integer|Float)\.<init>|\((Byte|Short|Integer|Float)\)$/.exec(value)
  if (boxed) return VALUE_47[boxed[1] ?? boxed[2]]
  // The six poses of an armour stand are constants of its class.
  return n >= 11 && n <= 16 && /^[a-z]+\.[a-z]$/.test(value) ? 'rotations' : 'string'
}

// What 1.9 to 1.13.2 has where the next version has something else, by the class's name there or
// by an entity type: the class's name and its fields in order.
const OLD_FIELDS = [
  [210, 340, 'Entity', 'Entity', 'shared_flags air_supply custom_name custom_name_visible silent no_gravity'],
  [107, 110, 'Entity', 'Entity', 'shared_flags air_supply custom_name custom_name_visible silent'],
  [210, 340, 'AreaEffectCloud', 'AreaEffectCloud', 'radius color waiting particle particle_parameter_1 particle_parameter_2'],
  [107, 110, 'AreaEffectCloud', 'AreaEffectCloud', 'radius color waiting particle'],
  [107, 340, 'Boat', 'Boat', 'hurt hurtdir damage type paddle_left paddle_right'],
  [315, 340, 'Zombie', 'Zombie', 'baby special_type hands_raised'],
  [107, 210, 'Zombie', 'Zombie', 'baby zombie_type converting hands_raised'],
  [107, 315, 'FireworkRocketEntity', 'FireworkRocketEntity', 'fireworks_item'],
  [107, 315, 'Pig', 'Pig', 'saddle'],
  [107, 210, 'horse', 'Horse', 'horse_flags horse_type type_variant owneruuid armor_type'],
  [107, 210, 'Guardian', 'Guardian', 'guardian_flags attack_target'],
  [107, 210, 'Shulker', 'Shulker', 'attach_face attach_pos peek'],
  [107, 210, 'skeleton', 'Skeleton', 'skeleton_type swinging_arms'],
  [393, 404, 'Entity', 'Entity', 'shared_flags air_supply custom_name custom_name_visible silent no_gravity'],
  [393, 404, 'LivingEntity', 'LivingEntity', 'living_entity_flags health effect_color effect_ambience arrow_count'],
  [401, 404, 'AbstractArrow', 'AbstractArrow', 'flags owneruuid'],
  [393, 393, 'AbstractArrow', 'AbstractArrow', 'flags'],
  [393, 404, 'Zombie', 'Zombie', 'baby special_type hands_raised drowned_conversion'],
  [393, 404, 'evoker', 'AbstractIllager', 'illager_flags'],
  [393, 404, 'FireworkRocketEntity', 'FireworkRocketEntity', 'fireworks_item attached_to_target'],
  [393, 404, 'Horse', 'Horse', 'type_variant armor_type'],
  [393, 404, 'Ocelot', 'Ocelot', 'cat_type'],
  [393, 404, 'skeleton', 'AbstractSkeleton', 'swinging_arms'],
  [393, 404, 'Villager', 'Villager', 'profession'],
  [393, 404, 'ZombieVillager', 'ZombieVillager', 'converting profession']
]
