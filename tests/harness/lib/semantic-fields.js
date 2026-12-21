// What each number in a packet means. One line per field:
//
//   <state and bound> <packet> <path> <meaning> [<from protocol>-<to protocol>]
//
// State and bound are `l`, `c` or `p` and `c` or `s`: `pc` is play, clientbound. A packet or a
// path may hold `*`. The first line that matches a field is its meaning:
//
//   enum:<name>   the place of a constant in one of the game's enums (data/semantics/enums.json)
//   bits:<name>   one bit per constant of that enum or table
//   table:<name>  a number the code compares with, from tables.json, written down from the jars
//   reg:<name>    an ID in a registry (registries.json); `+1` when 0 is kept for "none" or "inline"
//   state         a block state
//   stat          a statistic, whose registry depends on its category
//   server        an ID in a registry this server sent, so the number itself has no fixed meaning
//   opaque        an ID the server or client made up: it must come back as it was
//   checked: ...  another test covers it, and which
//   = ...         the same number means the same in every version, and what it is
//
// A field with no line is compared as a plain number and listed as not reviewed.

const TEXT = `
pc multi_block_change records[].blockId = a block and its damage value; checked: legacy_state -340
pc multi_block_change records[].blockId state 393-
pc multi_block_change records[] = a state and a place in one number, checked by test/semantics
pc block_change type = a block and its damage value -340
pc login gameMode enum:game_mode
pc login|respawn *gamemode enum:game_mode
pc login|respawn *previousGame?ode enum:game_mode
pc login|respawn|difficulty difficulty enum:difficulty
pc entity_equipment slot enum:equipment_slot
pc entity_equipment equipments[].slot enum:equipment_slot
pc animation animation table:animation
pc spawn_entity type reg:entity_type 477-
pc spawn_entity_living type reg:entity_type
pc *entity_effect effectId reg:mob_effect
pc sound_effect|entity_sound_effect soundId reg:sound_event 107-760
pc entity_sound_effect soundId reg:sound_event+1 761-765
pc * *soundCategory enum:sound_source
pc stop_sound source enum:sound_source
pc world_particles particleId reg:particle_type
pc block_change type state
pc add_transient_block blockState state
pc acknowledge_player_digging block state
pc acknowledge_player_digging status enum:player_action
pc block_action blockId reg:block
pc world_event effectId table:level_event
pc game_state_change reason table:game_event
pc open_window inventoryType reg:menu 477-
pc map icons[].type enum:map_decoration 393-765
pc map icons[].type reg:map_decoration_type 766-
pc tile_entity_data action table:block_entity_action 47-756
pc tile_entity_data action reg:block_entity_type 757-
pc statistics entries[].categoryId reg:stat_type
pc player_info action enum:player_info_action 47-760
pc player_info action bits:player_info_action 761-
pc player_info data[].gamemode enum:game_mode
pc player_info data[].*crypto* = the player's chat key
pc abilities flags bits:abilities
ps abilities flags bits:abilities
pc scoreboard_objective action table:objective_action
pc scoreboard_objective type enum:objective_render
pc scoreboard_score action enum:score_method
pc scoreboard_display_objective position table:display_slot
pc teams mode table:team_action
pc teams color enum:chat_formatting -340
pc teams formatting enum:chat_formatting 393-775
pc teams color enum:team_color 776-
pc teams nameTagVisibility enum:team_visibility 770-
pc teams collisionRule enum:team_collision 770-
pc combat_event event enum:combat_event
pc world_border action enum:border_action
pc title action enum:title_action
pc boss_bar action enum:boss_operation
pc boss_bar color enum:boss_color
pc boss_bar dividers enum:boss_overlay
pc boss_bar flags bits:boss_flags
pc set_cooldown itemID reg:item
pc * properties[].modifiers[].operation enum:attribute_operation
pc entity_update_attributes properties[].key reg:attribute 766-
pc advancements *frameType enum:frame_type
pc unlock_recipes action enum:recipe_state
pc spawn_entity_painting title reg:motive 393-
pc spawn_entity_painting direction table:painting_direction
pc face_player feet_eyes enum:anchor
pc face_player entity_feet_eyes enum:anchor
pc declare_recipes *<*crafting*>.category enum:crafting_category
pc open_book hand enum:hand
pc explosion block_interaction_type enum:explosion_interaction
pc damage_event sourceTypeId server
pc chat_suggestions action enum:chat_suggestions
pc player_chat filterType enum:chat_filter
pc * *<only_with_component>.component reg:data_component_type
pc recipe_book_add *isplay*.type reg:slot_display
pc recipe_book_add *category reg:recipe_book_category
pc map_chunk heightmaps[].type enum:heightmap
pc map_chunk biomes[] reg:worldgen/biome 573-736
pc tracked_waypoint operation enum:waypoint_operation
pc tracked_waypoint waypoint.type enum:waypoint_type
pc open_sign_entity slot enum:sign_slot
pc swing_animation hand enum:hand
pc swing_animation animation.type enum:swing_animation
pc world_particles randomization enum:particle_randomization
pc sync_entity_position position.type enum:position_path
pc entity_status entityStatus table:entity_event
pc position|entity_teleport flags bits:relative
pc map_chunk blockEntities[].type reg:block_entity_type
pc debug_* * checked: not at all, the packets of the developers' debug renderers
pc * *<minecraft:block_state> state
ps block_dig status enum:player_action
ps block_dig face enum:direction
ps block_place direction enum:direction
ps entity_action actionId enum:player_command
ps client_command payload|actionId enum:client_command
ps use_entity mouse enum:interact_action
ps use_entity|arm_animation|block_place|use_item hand enum:hand
ps edit_book hand enum:hand 401-755
ps settings chatFlags enum:chat_visibility
ps settings mainHand enum:arm
ps settings particleStatus enum:particle_status
cs settings chatFlags enum:chat_visibility
cs settings mainHand enum:arm
cs settings particleStatus enum:particle_status
ps resource_pack_receive result enum:resource_pack_action
cs resource_pack_receive result enum:resource_pack_action
ps window_click mode enum:container_input
ps advancement_tab action enum:seen_advancements
ps set_beacon_effect *_effect reg:mob_effect
ps update_command_block mode enum:command_block_mode
ps update_structure_block action enum:structure_update
ps update_structure_block mode enum:structure_mode
ps update_structure_block mirror enum:mirror
ps update_structure_block rotation enum:rotation
ps set_difficulty newDifficulty enum:difficulty
ps recipe_book bookId enum:recipe_book
ps change_gamemode mode enum:game_mode
ps test_instance_block_action action enum:test_instance_action
ps test_instance_block_action data.rotation enum:rotation
ps test_instance_block_action data.status enum:test_instance_status
ps set_test_block mode enum:test_block_mode
ps update_sign slot enum:sign_slot
cc|cs server_links links[].knownType enum:server_link
pc server_links links[].knownType enum:server_link
`

const compile = glob => new RegExp('^(' + glob.replace(/[.+()[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.') + ')$')

export const FIELDS = TEXT.trim().split('\n').map(line => {
  const [where, packet, path, ...rest] = line.split(' ')
  let [from, to] = [0, Infinity]
  if (/^\d*-\d*$/.test(rest.at(-1))) {
    const [a, b] = rest.pop().split('-')
    if (a) from = Number(a)
    if (b) to = Number(b)
  }
  return { where: compile(where), packet: compile(packet), path: compile(path), meaning: rest.join(' '), from, to, line }
})

const cache = new Map()

/** The meaning of a field in one version, or null when nobody has written it down. */
export function meaningOf (protocol, state, direction, packet, path) {
  const key = `${protocol} ${state} ${direction} ${packet} ${path}`
  if (!cache.has(key)) {
    const where = state[0] + (direction === 'toClient' ? 'c' : 's')
    let hit = FIELDS.find(f => protocol >= f.from && protocol <= f.to && f.where.test(where) && f.packet.test(packet) && f.path.test(path))?.meaning ?? null
    // Shared types, wherever they are.
    if (!hit) {
      if (/(^|\.)(sound|soundEvent|breakSound|blockSound|[a-zA-Z_]*[sS]ound)\.soundId$/.test(path) || /(^|\.)soundId$/.test(path)) hit = 'reg:sound_event'
      else if (/(^|[.\]>])itemId$/.test(path)) hit = 'reg:item'
      else if (/(^|[.\]>])blockId$/.test(path) && protocol < 393) hit = 'reg:item'
      else if (/omponents\[\]\.type$/.test(path)) hit = 'reg:data_component_type'
      else if (/([pP]article(s\[\])?|^data)\.type$/.test(path) && packet !== 'tracked_waypoint') hit = 'reg:particle_type'
      else if (/(blockState|<optional_block_state>|<block_state>)$/.test(path)) hit = 'state'
      else if (/entityId$/i.test(path)) hit = '= the entity the server numbered'
    }
    cache.set(key, hit)
  }
  return cache.get(key)
}
