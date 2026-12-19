// The 26.2 (776) wire layouts that differ from 26.1 (775), in minecraft-data's protodef form, and
// the corrections to minecraft-data's 26.1 data that every later version inherits. Each entry was
// read from the 26.2 server jar with javap (tools/supplement/javap.mjs); 26.2 has no Calcite
// branch to compare with.
//
// `node tools/supplement/layouts/26.2.mjs` writes layouts/26.2.json, which protocol.mjs reads.

import { writeLayout, container, option, typeOf, withFields, addField } from './lib.mjs'

const holder = (baseName, data) => ['registryEntryHolder', { baseName, otherwise: { name: 'data', type: data } }]

writeLayout('26.2', {
  '//': '26.2 (776) against 26.1 (775), and corrections to minecraft-data 26.1. Read from the 26.2 server jar with javap; see data/supplement/README.md.',
  cases: {
    'data component types': {
      // SulfurCubeContent: ItemStackTemplate.STREAM_CODEC.
      sulfur_cube_content: 'ItemStackTemplate',
      // Corrections to minecraft-data 26.1, whose layouts for these four are the 1.21.5-era
      // EitherHolder (a bool, then a holder or a key). The 26.1 and 26.2 jars use
      // DamageType.STREAM_CODEC (ByteBufCodecs.holderRegistry, an ID) and, for the others, the
      // registry's ByteBufCodecs.holder (an ID + 1, or 0 and the value inline).
      damage_type: 'varint',
      instrument: holder('instrumentId', 'InstrumentData'),
      jukebox_playable: holder('songId', 'JukeboxSongData'),
      provides_trim_material: holder('materialId', 'ArmorTrimMaterial')
    },
    'particle types': {
      sulfur_bubbles: null,
      noxious_gas: null,
      noxious_gas_cloud: null,
      // GeyserParticleOptions: the water blocks (an int); the base and poof add a float.
      geyser: container([{ name: 'waterBlocks', type: 'i32' }]),
      geyser_plume: container([{ name: 'waterBlocks', type: 'i32' }]),
      geyser_base: container([{ name: 'waterBlocks', type: 'i32' }, { name: 'burstImpulseBase', type: 'f32' }]),
      geyser_poof: container([{ name: 'waterBlocks', type: 'i32' }, { name: 'burstImpulseBase', type: 'f32' }]),
      sulfur_cube_goo: null
    },
    // team_color replaces color at the same ID, a singleton.
    'command argument types': { 'minecraft:team_color': null }
  },
  login: {
    toClient: {
      types: {
        // ClientboundLoginFinishedPacket: the profile, then a session UUID.
        packet_success: addField(typeOf('26.1', ['login', 'toClient', 'packet_success']), { name: 'sessionId', type: 'UUID' })
      }
    }
  },
  play: {
    toClient: {
      types: {
        // ClientboundLoginPacket: onlineMode (a bool) before enforcesSecureChat.
        packet_login: addField(typeOf('26.1', ['play', 'toClient', 'packet_login']), { name: 'onlineMode', type: 'bool' }, 'enforcesSecureChat'),
        // ClientboundSetPlayerTeamPacket.Parameters: the name, prefix and suffix, the name tag
        // visibility and collision rule, an optional TeamColor ID (BLACK 0 to WHITE 15, which
        // replaced the ChatFormatting), and the flags last.
        packet_teams: (() => {
          const t = typeOf('26.1', ['play', 'toClient', 'packet_teams'])
          const params = t[1].find(f => f.anon).type[1]
          const old = Object.fromEntries(params.fields.add[1].map(f => [f.name, f.type]))
          const now = container([
            { name: 'name', type: old.name },
            { name: 'prefix', type: old.prefix },
            { name: 'suffix', type: old.suffix },
            { name: 'nameTagVisibility', type: old.nameTagVisibility },
            { name: 'collisionRule', type: old.collisionRule },
            { name: 'color', type: option('varint') },
            { name: 'flags', type: old.flags }
          ])
          params.fields.add = now
          params.fields.change = now
          return t
        })()
      }
    },
    toServer: {
      types: {
        packet_spectate_entity: null,
        // ServerboundSpectatorActionPacket: ByteBufCodecs.OPTIONAL_VAR_INT, the entity to spectate.
        packet_spectator_action: container([{ name: 'spectateEntityId', type: 'optvarint' }]),
        // Correction to minecraft-data 26.1: ServerboundSetStructureBlockPacket reads the seed
        // with readVarLong (minecraft-data has varint).
        packet_update_structure_block: withFields(typeOf('26.1', ['play', 'toServer', 'packet_update_structure_block']), { seed: 'varlong' })
      }
    }
  }
})
