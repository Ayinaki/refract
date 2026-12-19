// The 26.3 (777) wire layouts that differ from 26.2 (776), in minecraft-data's protodef form.
// Every entry was read from the 26.3 server jar with javap (tools/supplement/javap.mjs) and
// compared with Calcite's 26.3 branch (MIT), which models the same packets. Nothing here is
// copied from either; these are the facts, written as protodef.
//
// `node tools/supplement/layouts/26.3.mjs` writes layouts/26.3.json, which protocol.mjs reads.

import { writeLayout, mapper, container, option, array, sw, typeOf, withFields } from './lib.mjs'

const hand = mapper('varint', ['main_hand', 'off_hand'])
const gameMode = ['survival', 'creative', 'adventure', 'spectator']

// ResolvableInt / ResolvableFloat.STREAM_CODEC: ByteBufCodecs.either, a bool, then the constant
// (true) or the key of a context provider registry entry (false).
const resolvable = (constant) => container([
  { name: 'isConstant', type: 'bool' },
  { name: 'value', type: sw('isConstant', { true: constant, false: 'string' }) }
])

// SwingAnimation.STREAM_CODEC, unchanged from 26.2's `swing_animation` component.
const swingAnimation = container([
  { name: 'type', type: mapper('varint', ['none', 'whack', 'stab']) },
  { name: 'duration', type: 'varint' }
])

// ClientboundMoveEntityPacket's VecDelta (new in 26.3). The packet writes a varint of
// onGround | stepCount << 1, then, for no steps, the move as three shorts in 1/4096ths, and
// otherwise each step as a varint of ticks and three shorts. protodef cannot shift a varint, so
// the varint is read as one byte split into its bits; that is exact while the step count is
// below 64, which keeps the varint to one byte.
const vecDelta = [
  { anon: true, type: ['bitfield', [{ name: 'steps', size: 7, signed: false }, { name: 'onGround', size: 1, signed: false }]] },
  {
    name: 'delta',
    type: sw('steps', {
      0: container([{ name: 'dX', type: 'i16' }, { name: 'dY', type: 'i16' }, { name: 'dZ', type: 'i16' }])
    }, array({ count: 'steps' }, container([
      { name: 'ticks', type: 'varint' },
      { name: 'dX', type: 'i16' }, { name: 'dY', type: 'i16' }, { name: 'dZ', type: 'i16' }
    ])))
  }
]

// ByteBufCodecs.BIT_SET is now BitSet.toByteArray behind a varint length (it was the long array).
// The light masks and FilterMask's PARTIALLY_FILTERED mask are its only users.
const bitSet = ['buffer', { countType: 'varint' }]
const lightMasks = { skyLightMask: bitSet, blockLightMask: bitSet, emptySkyLightMask: bitSet, emptyBlockLightMask: bitSet }

writeLayout('26.3', {
  '//': '26.3 (777) against 26.2 (776). Read from the 26.3 server jar with javap and checked against Calcite 26.3; see data/supplement/README.md.',
  types: {
    // CommonPlayerSpawnInfo: the game type is GameType.STREAM_CODEC, a varint, and the previous
    // one GameType.OPTIONAL_STREAM_CODEC, an OPTIONAL_VAR_INT (0 for none, else id + 1); both
    // were bytes before.
    ResolvableInt: resolvable('i32'),
    ResolvableFloat: resolvable('f32'),
    SwingAnimation: swingAnimation,
    // PositionPath.STREAM_CODEC: its Type by ordinal, LINEAR an end position, STEPPED a list of
    // PositionStep, each a Vec3 and a varint tick offset.
    PositionPath: container([
      { name: 'type', type: mapper('varint', ['linear', 'stepped']) },
      {
        name: 'path',
        type: sw('type', {
          linear: 'vec3f64',
          stepped: array('varint', container([{ name: 'position', type: 'vec3f64' }, { name: 'tickOffset', type: 'varint' }]))
        })
      }
    ]),
    // Instrument.DIRECT_STREAM_CODEC gained durabilityDamage, a varint, before the description.
    InstrumentData: container([
      { name: 'soundEvent', type: 'ItemSoundHolder' },
      { name: 'useDuration', type: 'f32' },
      { name: 'range', type: 'f32' },
      { name: 'durabilityDamage', type: 'varint' },
      { name: 'description', type: 'anonymousNbt' }
    ]),
    // TrimMaterial.DIRECT_STREAM_CODEC: a palette ID in place of MaterialAssetGroup (the asset
    // base and its per-armor overrides), then the description.
    ArmorTrimMaterial: container([
      { name: 'paletteId', type: 'string' },
      { name: 'description', type: 'anonymousNbt' }
    ]),
    // SignText.STREAM_CODEC: four messages, optionally the four filtered ones, the color and
    // whether it glows.
    SignText: container([
      { name: 'messages', type: array({ count: 4 }, 'anonymousNbt') },
      { name: 'filteredMessages', type: option(array({ count: 4 }, 'anonymousNbt')) },
      { name: 'color', type: 'DyeColor' },
      { name: 'hasGlowingText', type: 'bool' }
    ])
  },
  cases: {
    'data component types': {
      attack_animation: 'SwingAnimation',
      interact_animation: 'SwingAnimation',
      // BlockTransformer.STREAM_CODEC: ByteBufCodecs.holderRegistry of the block_transformer
      // registry, the entry's network ID.
      block_transformer: 'varint',
      villager_food: container([{ name: 'nutrition', type: 'varint' }]),
      compostable: container([{ name: 'layers', type: 'ResolvableInt' }]),
      cooking_fuel: container([{ name: 'burnTime', type: 'ResolvableInt' }, { name: 'speedMultiplier', type: 'ResolvableFloat' }]),
      brewing_fuel: container([{ name: 'uses', type: 'ResolvableInt' }, { name: 'speedMultiplier', type: 'ResolvableFloat' }]),
      mob_visibility: container([{ name: 'targetingEntityTypes', type: ['registryEntryHolderSet', { base: { name: 'name', type: 'string' }, otherwise: { name: 'ids', type: 'varint' } }] }, { name: 'visibility', type: 'f32' }]),
      // DecoratedPotPatterns.STREAM_CODEC: holderRegistry of decorated_pot_pattern.
      provides_pottery_pattern: 'varint',
      sign_text_front: 'SignText',
      sign_text_back: 'SignText',
      waxed: null,
      // PotDecorations.STREAM_CODEC: back, left, right and front, each an optional
      // ItemStackTemplate (it was a list of up to four item IDs).
      pot_decorations: container(['back', 'left', 'right', 'front'].map(name => ({ name, type: option('ItemStackTemplate') }))),
      'cushion/color': 'DyeColor'
    },
    'particle types': { red_poplar_leaves: null, orange_poplar_leaves: null, yellow_poplar_leaves: null },
    'command argument types': {
      'minecraft:context_float_provider': null,
      'minecraft:context_int_provider': null,
      'minecraft:slot_source': null,
      'minecraft:feature': null,
      'minecraft:swing_animation': null
    },
    'entity data serializers': { dye_color: 'DyeColor' },
    // SlotDisplay.TagSlotDisplay: a HolderSet of items (ByteBufCodecs.holderSet), not a tag key.
    'slot display types': {
      tag: ['registryEntryHolderSet', { base: { name: 'name', type: 'string' }, otherwise: { name: 'ids', type: 'varint' } }]
    }
  },
  packetNames: {
    play: { toServer: { 'minecraft:punch': 'punch' } }
  },
  configuration: {
    toClient: {
      types: {
        packet_post_effects: container([{ name: 'postEffects', type: array('varint', 'string') }])
      }
    }
  },
  play: {
    toClient: {
      types: {
        SpawnInfo: container([
          { name: 'dimension', type: 'varint' },
          { name: 'name', type: 'string' },
          { name: 'hashedSeed', type: 'i64' },
          { name: 'gamemode', type: mapper('varint', gameMode) },
          { name: 'previousGamemode', type: 'optvarint' },
          { name: 'isDebug', type: 'bool' },
          { name: 'isFlat', type: 'bool' },
          { name: 'death', type: option('GlobalPos') },
          { name: 'portalCooldown', type: 'varint' },
          { name: 'seaLevel', type: 'varint' }
        ]),
        packet_post_effects: container([{ name: 'postEffects', type: array('varint', 'string') }]),
        packet_map_chunk: withFields(typeOf('26.2', ['play', 'toClient', 'packet_map_chunk']), lightMasks),
        packet_update_light: withFields(typeOf('26.2', ['play', 'toClient', 'packet_update_light']), lightMasks),
        packet_player_chat: withFields(typeOf('26.2', ['play', 'toClient', 'packet_player_chat']), {
          filterTypeMask: sw('filterType', { 2: bitSet }, 'void')
        }),
        packet_add_transient_block: container([{ name: 'location', type: 'position' }, { name: 'blockState', type: 'varint' }]),
        packet_swing_animation: container([{ name: 'entityId', type: 'varint' }, { name: 'hand', type: hand }, { name: 'animation', type: 'SwingAnimation' }]),
        packet_explosion: container([
          { name: 'center', type: 'vec3f64' },
          { name: 'radius', type: 'f32' },
          { name: 'blockCount', type: 'i32' },
          { name: 'playerKnockback', type: option('vec3f64') },
          { name: 'explosionParticle', type: 'Particle' },
          { name: 'sound', type: 'ItemSoundHolder' },
          { name: 'blockParticles', type: array('varint', 'ExplosionParticleEntry') },
          { name: 'playSound', type: 'bool' }
        ]),
        packet_world_particles: container([
          { name: 'particle', type: 'Particle' },
          { name: 'longDistance', type: 'bool' },
          { name: 'alwaysShow', type: 'bool' },
          { name: 'x', type: 'f64' },
          { name: 'y', type: 'f64' },
          { name: 'z', type: 'f64' },
          { name: 'offsetX', type: 'f32' },
          { name: 'offsetY', type: 'f32' },
          { name: 'offsetZ', type: 'f32' },
          { name: 'maxSpeedX', type: 'f32' },
          { name: 'maxSpeedY', type: 'f32' },
          { name: 'maxSpeedZ', type: 'f32' },
          { name: 'amount', type: 'varint' },
          { name: 'randomization', type: mapper('varint', ['default', 'alternative', 'alternative_with_speed']) }
        ]),
        packet_open_sign_entity: container([{ name: 'location', type: 'position' }, { name: 'slot', type: mapper('varint', ['back', 'front']) }]),
        packet_sync_entity_position: container([
          { name: 'entityId', type: 'varint' },
          { name: 'position', type: 'PositionPath' },
          { name: 'yaw', type: 'f32' },
          { name: 'pitch', type: 'f32' },
          { name: 'onGround', type: 'bool' }
        ]),
        packet_rel_entity_move: container([{ name: 'entityId', type: 'varint' }, ...vecDelta]),
        packet_entity_move_look: container([{ name: 'entityId', type: 'varint' }, ...vecDelta, { name: 'yaw', type: 'i8' }, { name: 'pitch', type: 'i8' }]),
        packet_entity_look: container([{ name: 'entityId', type: 'varint' }, { name: 'onGround', type: 'bool' }, { name: 'yaw', type: 'i8' }, { name: 'pitch', type: 'i8' }]),
        // The display's x and y moved out of DisplayInfo into PositionedAdvancement, after the
        // advancement holder (ID and advancement).
        packet_advancements: container([
          { name: 'reset', type: 'bool' },
          {
            name: 'advancementMapping',
            type: array('varint', container([
              { name: 'key', type: 'string' },
              {
                name: 'value',
                type: container([
                  { name: 'parentId', type: option('string') },
                  {
                    name: 'displayData',
                    type: option(container([
                      { name: 'title', type: 'anonymousNbt' },
                      { name: 'description', type: 'anonymousNbt' },
                      { name: 'icon', type: 'ItemStackTemplate' },
                      { name: 'frameType', type: 'varint' },
                      { name: 'flags', type: ['bitfield', [{ name: 'unused', size: 29, signed: false }, { name: 'hidden', size: 1, signed: false }, { name: 'show_toast', size: 1, signed: false }, { name: 'has_background_texture', size: 1, signed: false }]] },
                      { name: 'backgroundTexture', type: sw('flags/has_background_texture', { 1: 'string' }) }
                    ]))
                  },
                  { name: 'requirements', type: array('varint', array('varint', 'string')) },
                  { name: 'sendsTelemtryData', type: 'bool' }
                ])
              },
              { name: 'xCord', type: 'f32' },
              { name: 'yCord', type: 'f32' }
            ]))
          },
          { name: 'identifiers', type: array('varint', 'string') },
          {
            name: 'progressMapping',
            type: array('varint', container([
              { name: 'key', type: 'string' },
              { name: 'value', type: array('varint', container([{ name: 'criterionIdentifier', type: 'string' }, { name: 'criterionProgress', type: option('i64') }])) }
            ]))
          },
          { name: 'showAdvancements', type: 'bool' }
        ])
      }
    },
    toServer: {
      types: {
        packet_teleport_confirm: container([
          { name: 'teleportId', type: 'varint' },
          { name: 'x', type: 'f64' },
          { name: 'y', type: 'f64' },
          { name: 'z', type: 'f64' },
          { name: 'yaw', type: 'f32' },
          { name: 'pitch', type: 'f32' }
        ]),
        packet_punch: container([]),
        // Lines first, then the SignTextSlot (BACK 0, FRONT 1), which was a leading bool.
        packet_update_sign: container([
          { name: 'location', type: 'position' },
          { name: 'text1', type: 'string' },
          { name: 'text2', type: 'string' },
          { name: 'text3', type: 'string' },
          { name: 'text4', type: 'string' },
          { name: 'slot', type: mapper('varint', ['back', 'front']) }
        ])
      }
    }
  }
})
