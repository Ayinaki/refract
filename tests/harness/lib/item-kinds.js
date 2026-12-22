// What an item is and what a player's own game does with it, by its name of today. An older game's
// items are the same ones under today's names, so one list tells what it does with a stand-in.
import fs from 'node:fs'

/** Every item of the newest version: its translation key, stack size, durability and so on (`bin/item-facts.js`). */
export const FACTS = JSON.parse(fs.readFileSync(new URL('./item-facts.json', import.meta.url)))

// Names older games had for items of today. `itemName` turns them round.
const RENAMED = {
  grass: 'short_grass', grass_path: 'dirt_path', sign: 'oak_sign', chain: 'iron_chain', scute: 'turtle_scute',
  zombie_pigman_spawn_egg: 'zombified_piglin_spawn_egg', rose_red: 'red_dye', dandelion_yellow: 'yellow_dye',
  cactus_green: 'green_dye', stone_slab: 'smooth_stone_slab', melon_block: 'melon'
}
export const itemName = (name, protocol) => name === 'stone_slab' && protocol >= 477 ? name : RENAMED[name] ?? name.replace(/^pottery_shard_(.*)$/, '$1_pottery_sherd')

const SHAPES = ['stairs', 'slab', 'wall', 'fence_gate', 'fence', 'trapdoor', 'door', 'button', 'pressure_plate',
  'hanging_sign', 'sign', 'banner', 'bed', 'carpet', 'shulker_box', 'leaves', 'sapling', 'candle', 'rail', 'torch', 'lantern', 'shelf']
const FLAT = /^(.*_)?(grass|fern|bush|roots|sprouts|fungus|vines?|lichen|petals|litter|tulip|orchid|allium|bluet|daisy|poppy|dandelion|cornflower|lily_of_the_valley|wither_rose|torchflower|eyeblossom|peony|lilac|rose_bush|sunflower|pitcher_plant|coral|coral_fan|bud|cluster|moss|propagule|kelp|seagrass|sugar_cane|bamboo|dripleaf|sea_pickle|frogspawn|resin_clump|sculk_vein|lily_pad|cobweb|ladder|string|redstone|seeds|carrot|potato|cocoa_beans|berries|pod|mushroom|wildflowers|shrub|cactus_flower|spore_blossom|pink_petals|azalea|crystal|ice_crystal|nether_wart|icicle|tripwire_hook|lever)$/
const TOOLS = ['sword', 'pickaxe', 'axe', 'shovel', 'hoe', 'spear']

/** What a player would call the kind of thing `name` is. */
export function kind (name) {
  const fact = FACTS[name]
  if (!fact) return null
  const tool = TOOLS.find(t => name.endsWith(`_${t}`))
  if (tool) return tool
  if (name === 'mace' || name === 'trident') return 'weapon'
  if (/_spawn_egg$/.test(name)) return 'spawn egg'
  if (/^music_disc_/.test(name)) return 'music disc'
  if (/(^|_)minecart$/.test(name)) return 'minecart'
  if (/_(chest_)?(boat|raft)$/.test(name)) return 'boat'
  if (/_bucket$|^bucket$/.test(name)) return 'bucket'
  if (/(^|_)bundle$/.test(name)) return 'bundle'
  if (/_(dye)$/.test(name) || name === 'bone_meal') return 'dye'
  if (/^(bow|crossbow)$/.test(name)) return 'bow'
  if (fact.slot && ['head', 'chest', 'legs', 'feet'].includes(fact.slot) && !fact.block) return `armor: ${fact.slot}`
  if (/_(horse_armor|harness)$|^saddle$|^wolf_armor$|_nautilus_armor$/.test(name)) return 'animal gear'
  if (fact.consumed && !fact.block) return fact.consumed === 'eat' ? 'food' : 'drink'
  if (/potion$/.test(name)) return 'potion'
  if (!fact.block) return 'item'
  if (/^(sea_lantern|jack_o_lantern|mangrove_roots|muddy_mangrove_roots|ice_crystal)$/.test(name)) return 'block'
  const shape = SHAPES.find(s => name === s || name.endsWith(`_${s}`))
  if (shape) return shape
  return FLAT.test(name) ? 'plant or flat block' : 'block'
}

/**
 * What the game does by itself when the player holds the use button with `name` in hand, away from
 * anything that reacts: `null`, or the way it goes. What is held long tells the server when it is let go.
 */
export function use (name, protocol) {
  const fact = FACTS[name]
  if (!fact) return null
  if (protocol <= 47 && name.endsWith('_sword')) return 'guard'
  if (fact.consumed) return fact.consumed
  if (name === 'bow' || name === 'crossbow') return 'draw'
  if (name === 'trident') return 'aim'
  if (name === 'shield') return 'guard'
  if (name === 'spyglass') return 'look'
  if (name === 'goat_horn') return 'blow'
  if (name === 'brush') return 'brush'
  if (/(^|_)bundle$/.test(name)) return 'empty'
  if (/_spear$/.test(name)) return 'charge'
  if (/^(snowball|ice_ball|egg|blue_egg|brown_egg|ender_pearl|ender_eye|experience_bottle|splash_potion|lingering_potion|wind_charge)$/.test(name)) return 'throw'
  if (name === 'fishing_rod') return 'cast'
  if (/^(written|writable|knowledge)_book$/.test(name)) return 'read'
  if (name === 'map') return 'fill'
  if (/_spawn_egg$/.test(name)) return 'spawn'
  if (/_(boat|raft)$/.test(name) || name === 'lily_pad' || name === 'frogspawn') return 'put on water'
  if (/(^|_)bucket$/.test(name) && name !== 'milk_bucket') return 'pour or fill'
  if (name === 'glass_bottle') return 'fill'
  if (fact.slot && ['head', 'chest', 'legs', 'feet'].includes(fact.slot) && fact.swaps !== false && !fact.block) return `wear: ${fact.slot}`
  return null
}

/** Uses that go on for as long as the button is held. */
export const HELD = new Set(['eat', 'drink', 'draw', 'aim', 'guard', 'look', 'blow', 'brush', 'empty', 'charge'])

/** Whether the game puts a block down by itself when `name` is used on another block. */
export const places = name => Boolean(FACTS[name]?.block)

// Blocks the games up to 1.12.2 put down in some places only, read from 1.8.9 and 1.12.2, and today's
// blocks of the same needs. An old game's own gates, trapdoors and pumpkins have limits today's don't
// have; a new gate shown as an old one is as good as that game's own. Dyes, seeds, sugar cane, doors and
// signs aren't blocks in the hand there, and are never held back.
const NEEDS = [
  ['soil', /(_sapling|_tulip|eyeblossom|_dandelion|_propagule)$|^(dandelion|poppy|blue_orchid|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|torchflower|red_shrub|short_grass|tall_grass|fern|large_fern|bush|firefly_bush|sunflower|lilac|rose_bush|peony|pitcher_plant)$/],
  ['dry soil', /^dead_bush$/],
  ['soil out of the light', /^(red|brown)_mushroom$/],
  ['sand', /^cactus$/],
  ['water', /^(lily_pad|frogspawn)$/],
  ['end stone', /^chorus_(plant|flower)$/],
  ['a wall', /^(ladder|vine|tripwire_hook)$/],
  ['a floor or a wall', /torch$/],
  ['a floor', /(rail|_pressure_plate|_carpet|_banner)$|^snow$/],
  ['a full side', /_button$|^lever$/]
]
const needs = name => NEEDS.find(([, which]) => which.test(name))?.[0] ?? 'nothing'

/**
 * Where the player's game puts `shown` down, if it doesn't let it go everywhere `item` can. Up to 1.12.2
 * the game says nothing to the server of a block it thinks can't go there, so the item is no use.
 */
export function heldBack (item, shown, protocol) {
  if (protocol > 340 || !places(item) || !places(shown)) return null
  const [real, fake] = [needs(item), needs(shown)]
  return fake === 'nothing' || fake === real ? null : fake
}
