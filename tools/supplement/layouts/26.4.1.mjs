// The 26.4.1 (779) wire layouts that differ from 26.4 (778), in minecraft-data's protodef form.
// The 26.4 and 26.4.1 server jars differ on the wire in two places only (tools/supplement/wireclasses.mjs):
//
// - ServerboundSetGameRulePacket.Entry names its rule with ByteBufCodecs.holderRegistry(GAME_RULE),
//   the rule's ID in the game_rule registry, where 26.4 sent its key as a string. The value stays
//   a string, now of at most 64 characters. protocol.mjs fills the rule mapper from the registry.
// - ModListPayload and PropertyMap limit their identifiers' length. minecraft-data reads custom
//   payloads as raw bytes, so nothing changes here.
//
// Read from the 26.4.1 server jar with javap and checked against Calcite's main branch (26.4.1).
//
// `node tools/supplement/layouts/26.4.1.mjs` writes layouts/26.4.1.json, which protocol.mjs reads.

import { writeLayout, container, array, mapper } from './lib.mjs'

writeLayout('26.4.1', {
  '//': '26.4.1 (779) against 26.4 (778). Read from the 26.4.1 server jar with javap and checked against Calcite 26.4.1; see data/supplement/README.md.',
  play: {
    toServer: {
      types: {
        packet_set_game_rule: container([
          { name: 'entries', type: array('varint', container([{ name: 'rule', type: mapper('varint', {}) }, { name: 'value', type: 'string' }])) }
        ])
      }
    }
  }
})
