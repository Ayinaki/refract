// What a client makes of the tree of commands it is sent. minecraft-data reads past a parser it does
// not know, and Mojang's client does not.

// The parsers of 1.13 to 1.18.2 go by name, and a name the client lacks makes it misread what follows.
// By the first protocol that has them (the arguments the 1.13, 1.13.2, 1.14, 1.16, 1.16.2 and 1.18.2 jars register).
const NAMED = [
  [393, 'bool float double integer long string', 'brigadier'],
  [393, 'entity game_profile block_pos vec3 vec2 block_state block_predicate item_stack item_predicate color component message nbt_path objective objective_criteria operation particle rotation scoreboard_slot score_holder swizzle team item_slot resource_location mob_effect function entity_anchor int_range float_range item_enchantment entity_summon'],
  [401, 'column_pos dimension'],
  [477, 'nbt_compound_tag nbt_tag time'],
  [735, 'uuid'],
  [751, 'angle'],
  [758, 'resource resource_or_tag']
]
// 1.19.3 to 26.3 look up the registry of these two as they read the tree, and give up on all of it if they
// lack it. The registries are the ones the client is sent as it joins and the ones built into it.
const LOOKS_UP = /^minecraft:resource(?:_or_tag)?$/
const BUILT_IN = ['entity_type', 'attribute', 'mob_effect', 'point_of_interest_type']

/** The parsers a client knows by name, or null from 1.19 on, where they are numbers. */
export function parsersOf (protocol) {
  if (protocol > 758) return null
  const known = new Set(NAMED.filter(([from]) => from <= protocol).flatMap(([, names, space = 'minecraft']) => names.split(' ').map(n => `${space}:${n}`)))
  // 1.14 made two of it.
  if (protocol < 477) known.add('minecraft:nbt')
  return known
}

/** The registries a packet of the join names, with their namespace. */
export function registriesIn (name, data) {
  if (name === 'registry_data') return data.id ? [data.id] : Object.keys(data.codec.value)
  return name === 'login' && data.dimensionCodec ? Object.keys(data.dimensionCodec.value) : []
}

/** Every command of a `declare_commands` packet as its words, such as `/time set <time>`: `[words, node]`. */
export function paths ({ nodes, rootIndex }) {
  const seen = new Set()
  const out = []
  const walk = (index, words) => {
    if (seen.has(index)) return
    seen.add(index)
    const node = nodes[index]
    const { name } = node.extraNodeData ?? {}
    const here = name === undefined ? words : [...words, node.flags.command_node_type === 2 ? `<${name}>` : name]
    if (name !== undefined) out.push([`/${here.join(' ')}`, node])
    for (const child of node.children) walk(child, here)
  }
  walk(rootIndex, [])
  return out
}

/** What stops a client from reading the tree: one line for each argument. */
export function unreadable (protocol, packet, sent = []) {
  const parsers = parsersOf(protocol)
  const registries = new Set([...sent, ...BUILT_IN.map(n => `minecraft:${n}`), ...protocol < 767 ? ['minecraft:enchantment'] : []])
  return paths(packet).flatMap(([words, node]) => {
    const { parser, properties } = node.extraNodeData
    if (node.flags.command_node_type !== 2) return []
    if (parsers && !parsers.has(parser)) return [`${words} has the parser ${parser}`]
    if (protocol >= 761 && protocol < 778 && LOOKS_UP.test(parser) && !registries.has(properties.registry)) return [`${words} looks up the registry ${properties.registry}`]
    return []
  })
}
