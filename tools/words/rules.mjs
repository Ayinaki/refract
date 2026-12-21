// What keys.mjs can't work out from the texts alone. README.md says when to add a rule.

const family = (mine, theirs) => [new RegExp(`^(?:${mine})\\.`), new RegExp(`^(?:${theirs})\\.`)]

// Which old keys may stand for a new one with the same text. Without this, an English homonym
// would do: `painting.minecraft.fire.title` isn't `tile.fire.name` in other languages. The first
// line that takes the new key counts; `null` allows only keys of its own family. Several old
// families are in order of preference.
export const FAMILIES = [
  family('block\\.minecraft', 'tile|item|block|container'),
  family('item\\.minecraft', 'item|tile|potion|tipped_arrow|splash_potion|lingering_potion|filled_map'),
  family('entity\\.minecraft', 'entity|item|tile'),
  family('color\\.minecraft', 'item\\.fireworksCharge'),
  family('jukebox_song', 'item\\.record'),
  family('effect', 'effect|potion'),
  family('potion', 'potion|item'),
  family('commands', 'commands?'),
  family('advancements', 'advancements|achievement'),
  family('flat_world_preset', 'createWorld'),
  family('multiplayer|disconnect', 'multiplayer|disconnect|connect'),
  [/^([a-zA-Z_]+)\./, null]
]

// The rules: [new key, first protocol, last protocol, old key, order]. The old key's text may
// differ from the new one's, but it must mean the same to a player. `order` lists the new key's
// arguments in the order the old text wants them; without it they are the same. An old key of
// `null` says the client has nothing, whatever the texts look like.
export const RULES = []
const rule = (from, to, pairs) => {
  for (const [key, old, order] of pairs) RULES.push([key, from, to, old, order])
}

const WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak']
const camel = id => id.replace(/_(.)/g, (_, c) => c.toUpperCase())
const pascal = id => id[0].toUpperCase() + camel(id).slice(1)

// Blocks and items 1.12.2 and older call something else.
rule(47, 340, [
  ...WOODS.flatMap(w => {
    const old = w === 'dark_oak' ? 'big_oak' : w
    return [
      [`block.minecraft.${w}_log`, `tile.log.${old}.name`],
      [`block.minecraft.${w}_planks`, `tile.wood.${old}.name`],
      [`block.minecraft.${w}_slab`, `tile.woodSlab.${old}.name`],
      [`block.minecraft.${w}_stairs`, w === 'oak' ? 'tile.stairsWood.name' : `tile.stairsWood${pascal(w)}.name`]
    ]
  }),
  ['block.minecraft.oak_button', 'tile.button.name'],
  ['block.minecraft.stone_button', 'tile.button.name'],
  ['block.minecraft.oak_trapdoor', 'tile.trapdoor.name'],
  ['block.minecraft.oak_pressure_plate', 'tile.pressurePlateWood.name'],
  ['block.minecraft.heavy_weighted_pressure_plate', 'tile.weightedPlate_heavy.name'],
  ['block.minecraft.light_weighted_pressure_plate', 'tile.weightedPlate_light.name'],
  ['block.minecraft.brown_mushroom', 'tile.mushroom.name'],
  ['block.minecraft.red_mushroom', 'tile.mushroom.name'],
  ['block.minecraft.brown_mushroom_block', 'tile.mushroom.name'],
  ['block.minecraft.red_mushroom_block', 'tile.mushroom.name'],
  ['block.minecraft.carved_pumpkin', 'tile.pumpkin.name'],
  ['block.minecraft.brick_slab', 'tile.stoneSlab.brick.name'],
  ['block.minecraft.stone_brick_slab', 'tile.stoneSlab.smoothStoneBrick.name'],
  ['block.minecraft.cut_sandstone', 'tile.sandStone.smooth.name'],
  ['block.minecraft.cut_red_sandstone', 'tile.redSandStone.smooth.name'],
  ['block.minecraft.daylight_detector', 'tile.daylightDetector.name'],
  ['block.minecraft.enchanting_table', 'tile.enchantmentTable.name'],
  ['block.minecraft.end_portal_frame', 'tile.endPortalFrame.name'],
  ['block.minecraft.mossy_cobblestone', 'tile.stoneMoss.name'],
  ['block.minecraft.nether_bricks', 'tile.netherBrick.name'],
  ['block.minecraft.quartz_pillar', 'tile.quartzBlock.lines.name'],
  ['block.minecraft.snow_block', 'tile.snow.name'],
  ['block.minecraft.sugar_cane', 'item.reeds.name'],
  ['block.minecraft.short_grass', 'tile.tallgrass.grass.name'],
  ['block.minecraft.tall_grass', 'tile.doublePlant.grass.name'],
  ['block.minecraft.wheat', 'item.wheat.name'],
  ['block.minecraft.chipped_anvil', 'tile.anvil.slightlyDamaged.name'],
  ['block.minecraft.damaged_anvil', 'tile.anvil.veryDamaged.name'],
  ['block.minecraft.player_head', 'item.skull.char.name'],
  ['block.minecraft.infested_stone', 'tile.monsterStoneEgg.stone.name'],
  ['block.minecraft.infested_cobblestone', 'tile.monsterStoneEgg.cobble.name'],
  ['block.minecraft.infested_stone_bricks', 'tile.monsterStoneEgg.brick.name'],
  ['block.minecraft.infested_mossy_stone_bricks', 'tile.monsterStoneEgg.mossybrick.name'],
  ['block.minecraft.infested_cracked_stone_bricks', 'tile.monsterStoneEgg.crackedbrick.name'],
  ['block.minecraft.infested_chiseled_stone_bricks', 'tile.monsterStoneEgg.chiseledbrick.name'],
  ['block.minecraft.bed.no_sleep', 'tile.bed.noSleep'],
  ['block.minecraft.bed.not_safe', 'tile.bed.notSafe'],
  ['block.minecraft.bed.occupied', 'tile.bed.occupied'],
  ['entity.minecraft.tnt', 'entity.PrimedTnt.name'],
  ['item.minecraft.chainmail_helmet', 'item.helmetChain.name'],
  ['item.minecraft.chainmail_chestplate', 'item.chestplateChain.name'],
  ['item.minecraft.chainmail_leggings', 'item.leggingsChain.name'],
  ['item.minecraft.chainmail_boots', 'item.bootsChain.name'],
  ['item.minecraft.enchanted_golden_apple', 'item.appleGold.name'],
  ['item.minecraft.glistering_melon_slice', 'item.speckledMelon.name'],
  ['item.minecraft.golden_horse_armor', 'item.horsearmorgold.name'],
  ['item.minecraft.melon_slice', 'item.melon.name'],
  ['item.minecraft.milk_bucket', 'item.milk.name'],
  ['item.minecraft.wheat_seeds', 'item.seeds.name'],
  ['item.minecraft.cod', 'item.fish.cod.raw.name'],
  ['item.minecraft.cooked_cod', 'item.fish.cod.cooked.name'],
  ['item.minecraft.tropical_fish', 'item.fish.clownfish.raw.name'],
  ['item.minecraft.pufferfish', 'item.fish.pufferfish.raw.name'],
  ['item.minecraft.salmon', 'item.fish.salmon.raw.name']
])
rule(335, 340, [
  ['block.minecraft.bed.too_far_away', 'tile.bed.tooFarAway'],
  ['block.minecraft.red_nether_bricks', 'tile.redNetherBrick.name']
])
// 1.11.2 and older have achievements, and say a player earned one in the same place.
rule(47, 316, [
  ['chat.type.advancement.task', 'chat.type.achievement'],
  ['chat.type.advancement.goal', 'chat.type.achievement'],
  ['chat.type.advancement.challenge', 'chat.type.achievement'],
  ['advancements.story.mine_diamond.title', 'achievement.diamonds']
])
// The same arguments by number, but not by meaning.
rule(315, 340, [
  ['commands.locate.biome.success', null],
  ['commands.locate.poi.success', null],
  ['commands.locate.structure.success', null]
])
rule(47, 340, [['commands.whitelist.list', null]])
