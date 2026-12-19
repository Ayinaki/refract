// The 26.4 (778) wire layouts that differ from 26.3 (777), in minecraft-data's protodef form.
// Every entry was read from the 26.4 server jar with javap (tools/supplement/javap.mjs) and
// compared with Calcite's 26.4 branch (MIT), which models the same packets. Nothing here is
// copied from either; these are the facts, written as protodef. The enum wire IDs were compared
// with 26.3's by encoding every constant with the jar's own STREAM_CODEC (java/EnumIds.java):
// none changed, so the many enums that moved to EnumStreamCodec need no entry here.
//
// `node tools/supplement/layouts/26.4.mjs` writes layouts/26.4.json, which protocol.mjs reads.

import { writeLayout, mapper, container, option, array, sw, typeOf, addField } from './lib.mjs'

// MinMaxBounds.Bounds.createStreamCodec: a byte of flags (1 min, 2 max), then each bound present.
// It replaced brigadier's number argument properties with the same bytes.
const bounds = (type) => container([
  { name: 'flags', type: ['bitfield', [{ name: 'unused', size: 6, signed: false }, { name: 'max_present', size: 1, signed: false }, { name: 'min_present', size: 1, signed: false }]] },
  { name: 'min', type: sw('flags/min_present', { 1: type }, 'void') },
  { name: 'max', type: sw('flags/max_present', { 1: type }, 'void') }
])

// ValidatableArgument.codecWithValidation: the argument's context key set, LootContextParamSets.STREAM_CODEC,
// which is ByteBufCodecs.registry(CONTEXT_KEY_SET), the entry's ID.
const contextKeySet = container([{ name: 'contextKeySet', type: 'varint' }])

// ByteBufCodecs.X509_XDH_PUBLIC_KEY: the key's X.509 encoding as a byte array behind a varint length.
const publicKey = ['buffer', { countType: 'varint' }]

// ConnectionOptionsPacket.FLAG_FIELD_STREAM_CODEC: one byte of flags (1 encryption, 2 compression).
const connectionOptions = 'i8'

// The 26.3 command node with SerializableSuggestionTypes in place of the suggestion provider's
// name: ByteBufCodecs.registry(COMMAND_SUGGESTION_TYPE), the entry's ID, then its STREAM_CODEC.
// Only `literal` has data, a list of strings. protocol.mjs fills the mapper from the registry.
function commandNode () {
  const node = typeOf('26.3', ['types', 'command_node'])
  const argument = node[1].find(f => f.name === 'extraNodeData').type[1].fields['2']
  const at = argument[1].findIndex(f => f.name === 'suggestionType')
  argument[1][at] = {
    name: 'suggestionType',
    type: sw('../flags/has_custom_suggestions', {
      1: container([
        { name: 'type', type: mapper('varint', {}) },
        { name: 'data', type: sw('type', {}) }
      ])
    }, 'void')
  }
  return node
}

// The entity paths debug subscription gained stuckCountdown (DebugPathInfo: the path, the
// largest node distance, then a varint). minecraft-data lists it in both the update and the event.
function withStuckCountdown (where) {
  const t = typeOf('26.3', where)
  let found = 0
  const walk = (n) => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!n || typeof n !== 'object') return
    for (const [k, v] of Object.entries(n)) {
      if (k === 'EntityPaths') {
        n[k] = container([{ name: 'path', type: 'Path' }, { name: 'maxNodeDistance', type: 'f32' }, { name: 'stuckCountdown', type: 'varint' }])
        found++
      } else walk(v)
    }
  }
  walk(t)
  if (found === 0) throw new Error(`no EntityPaths in ${where.join('.')}`)
  return t
}

// VecDelta.read: from 26.4 a stepped delta starts with startImmediately (a bool) before the steps.
// protodef can't count an array by a field outside its own container, so the bool is a field of
// its own, read only when there are steps, ahead of 26.3's unchanged delta.
function moveWithStart (name) {
  const t = typeOf('26.3', ['play', 'toClient', name])
  const at = t[1].findIndex(f => f.name === 'delta')
  t[1].splice(at, 0, { name: 'startImmediately', type: sw('steps', { 0: 'void' }, 'bool') })
  return t
}

const equipmentSlot = typeOf('26.3', ['types', 'SlotComponent'])[1].find(f => f.name === 'data').type[1].fields.equippable[1][0].type
const useAnimation = typeOf('26.3', ['types', 'SlotComponent'])[1].find(f => f.name === 'data').type[1].fields.consumable[1][1].type

// TransferPacket: the host, the port, and from 26.4 a map of string properties
// (ByteBufCodecs.map: a varint count, then each key and value).
const transfer = container([
  { name: 'host', type: 'string' },
  { name: 'port', type: 'varint' },
  { name: 'properties', type: array('varint', container([{ name: 'key', type: 'string' }, { name: 'value', type: 'string' }])) }
])

writeLayout('26.4', {
  '//': '26.4 (778) against 26.3 (777). Read from the 26.4 server jar with javap and checked against Calcite 26.4; see data/supplement/README.md.',
  types: {
    command_node: commandNode(),
    packet_common_transfer: transfer,
    DebugSubscriptionUpdate: withStuckCountdown(['types', 'DebugSubscriptionUpdate']),
    DebugSubscriptionEvent: withStuckCountdown(['types', 'DebugSubscriptionEvent']),
    // PositionPath.Stepped: the steps, then startImmediately (a bool). The Type IDs are unchanged.
    PositionPath: container([
      { name: 'type', type: mapper('varint', ['linear', 'stepped']) },
      {
        name: 'path',
        type: sw('type', {
          linear: 'vec3f64',
          stepped: container([
            { name: 'steps', type: array('varint', container([{ name: 'position', type: 'vec3f64' }, { name: 'tickOffset', type: 'varint' }])) },
            { name: 'startImmediately', type: 'bool' }
          ])
        })
      }
    ])
  },
  cases: {
    'data component types': {
      // Consumable: the sound became optional.
      consumable: container([
        { name: 'consume_seconds', type: 'f32' },
        { name: 'animation', type: useAnimation },
        { name: 'sound', type: option('ItemSoundHolder') },
        { name: 'makes_particles', type: 'bool' },
        { name: 'effects', type: array('varint', 'ItemConsumeEffect') }
      ]),
      // Equippable: the equip and shearing sounds became optional.
      equippable: container([
        { name: 'slot', type: equipmentSlot },
        { name: 'sound', type: option('ItemSoundHolder') },
        { name: 'model', type: option('string') },
        { name: 'cameraOverlay', type: option('string') },
        { name: 'allowedEntities', type: option('IDSet') },
        { name: 'dispensable', type: 'bool' },
        { name: 'swappable', type: 'bool' },
        { name: 'damageable', type: 'bool' },
        { name: 'equipOnInteract', type: 'bool' },
        { name: 'shearable', type: 'bool' },
        { name: 'shearingSound', type: option('ItemSoundHolder') }
      ]),
      // DataComponents registers it with persistent(DispenseBehavior.CODEC) and no
      // networkSynchronized, and DataComponentType$Builder.build() then falls back to
      // ByteBufCodecs.fromCodecWithRegistries(codec): the codec's network NBT, as for custom_data,
      // lock and the five others. The value is a Holder<List<DispenseBehavior>>: a string for a
      // registry entry, a list of compounds for an inline value. Seen on the wire in 26.4.
      dispense_behavior: 'anonymousNbt',
      // TooltipDisplay: splitLines (a bool) first.
      tooltip_display: container([
        { name: 'splitLines', type: 'bool' },
        { name: 'hideTooltip', type: 'bool' },
        { name: 'hiddenComponents', type: array('varint', 'varint') }
      ])
    },
    'particle types': {
      freezing: null,
      // BubbleColumnUpParticleOptions and WaterCurrentDownParticleOptions, a float each.
      bubble_column_up: container([{ name: 'popChance', type: 'f32' }]),
      current_down: container([{ name: 'radius', type: 'f32' }])
    },
    // SerializableArgumentTypes: the entry's STREAM_CODEC. Singleton types write nothing.
    'command argument types': {
      'minecraft:bool': null,
      'minecraft:word': null,
      'minecraft:quoted_string': null,
      'minecraft:greedy_string': null,
      'minecraft:double': bounds('f64'),
      'minecraft:float': bounds('f32'),
      'minecraft:integer': bounds('i32'),
      'minecraft:long': bounds('i64'),
      // TimeArgument: Bounds<Integer> (it was the minimum alone, an int).
      'minecraft:time': bounds('i32'),
      // PatternStringArgument: the pattern (a string), then an optional error message
      // (ComponentSerialization.TRUSTED_OPTIONAL_STREAM_CODEC).
      'minecraft:pattern': container([{ name: 'pattern', type: 'string' }, { name: 'errorMessage', type: option('anonymousNbt') }]),
      // Vec2Argument and Vec3Argument: centerCorrect, a bool (they had no properties before).
      'minecraft:vec2': container([{ name: 'centerCorrect', type: 'bool' }]),
      'minecraft:vec3': container([{ name: 'centerCorrect', type: 'bool' }]),
      'minecraft:context_float_provider': contextKeySet,
      'minecraft:context_int_provider': contextKeySet,
      'minecraft:loot_modifier': contextKeySet,
      'minecraft:loot_predicate': contextKeySet,
      'minecraft:loot_table': contextKeySet,
      'minecraft:slot_source': contextKeySet
    },
    'command suggestion types': {
      // SuggestLiteralString: the strings to suggest, a list.
      'minecraft:literal': container([{ name: 'values', type: array('varint', 'string') }]),
      'minecraft:ask_server': null,
      'minecraft:available_sounds': null,
      'minecraft:summonable_entities': null,
      'minecraft:post_effects': null
    }
  },
  packetNames: {
    login: { toClient: { 'minecraft:key': 'key', 'minecraft:setup_compression': 'setup_compression', 'minecraft:apply_options': 'apply_options' } },
    configuration: { toClient: { 'minecraft:commands': 'declare_commands' } }
  },
  login: {
    toClient: {
      types: {
        packet_encryption_begin: null,
        packet_compress: null,
        // ClientboundKeyPacket: the salt (a long), the server ID (a string of at most 20), the
        // server's X25519 public key, and whether the client should authenticate.
        packet_key: container([
          { name: 'salt', type: 'i64' },
          { name: 'serverId', type: 'string' },
          { name: 'publicKey', type: publicKey },
          { name: 'shouldAuthenticate', type: 'bool' }
        ]),
        packet_setup_compression: container([{ name: 'threshold', type: 'varint' }]),
        packet_apply_options: container([{ name: 'options', type: connectionOptions }]),
        // ClientboundLoginFinishedPacket: the connection options to apply after login_acknowledged.
        packet_success: addField(typeOf('26.3', ['login', 'toClient', 'packet_success']), { name: 'options', type: connectionOptions })
      }
    },
    toServer: {
      types: {
        // ServerboundKeyPacket: the client's X25519 public key, then a fixed 32-byte HMAC.
        packet_encryption_begin: container([
          { name: 'publicKey', type: publicKey },
          { name: 'signature', type: ['buffer', { count: 32 }] }
        ]),
        packet_options_applied: container([])
      }
    }
  },
  configuration: {
    toClient: {
      types: {
        packet_declare_commands: typeOf('26.3', ['play', 'toClient', 'packet_declare_commands'])
      }
    }
  },
  play: {
    toClient: {
      types: {
        // CommonPlayerSpawnInfo: the hashed seed and isDebug are gone.
        SpawnInfo: container([
          { name: 'dimension', type: 'varint' },
          { name: 'name', type: 'string' },
          { name: 'gamemode', type: mapper('varint', ['survival', 'creative', 'adventure', 'spectator']) },
          { name: 'previousGamemode', type: 'optvarint' },
          { name: 'isFlat', type: 'bool' },
          { name: 'death', type: option('GlobalPos') },
          { name: 'portalCooldown', type: 'varint' },
          { name: 'seaLevel', type: 'varint' }
        ]),
        // ClientboundAddEntityMotionPacket: the entity, and the impulse as Vec3.LP_STREAM_CODEC.
        packet_add_entity_motion: container([{ name: 'entityId', type: 'varint' }, { name: 'impulse', type: 'lpVec3' }]),
        // ClientboundExplodePacket: the player's knockback moved to add_entity_motion; the
        // particle and the sound became optional, and playSound is gone.
        packet_explosion: container([
          { name: 'center', type: 'vec3f64' },
          { name: 'radius', type: 'f32' },
          { name: 'blockCount', type: 'i32' },
          { name: 'explosionParticle', type: option('Particle') },
          { name: 'sound', type: option('ItemSoundHolder') },
          { name: 'blockParticles', type: array('varint', 'ExplosionParticleEntry') }
        ]),
        // ClientboundEntityPositionSyncPacket: the head yaw (a float) after the pitch.
        packet_sync_entity_position: container([
          { name: 'entityId', type: 'varint' },
          { name: 'position', type: 'PositionPath' },
          { name: 'yaw', type: 'f32' },
          { name: 'pitch', type: 'f32' },
          { name: 'headYaw', type: 'f32' },
          { name: 'onGround', type: 'bool' }
        ]),
        packet_rel_entity_move: moveWithStart('packet_rel_entity_move'),
        packet_entity_move_look: moveWithStart('packet_entity_move_look')
      }
    }
  }
})
