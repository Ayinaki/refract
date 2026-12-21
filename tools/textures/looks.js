// What each pack shows, and on what: the one list `build.js` makes the packs and the engine's
// table from. How the carriers were chosen is in docs/dev/LEGACY_TEXTURES.md.
//
// A *carrier* is a block state the client has twice: two states that look, and act, the same. The
// engine sends real blocks as one of the two (`clear`) and the stand-in as the other (`show`), and
// the pack gives that other one a look of its own. Both lists hold pairs of [block, properties] in
// 26.4's names: every state of the first that has the properties is sent as the second, which keeps
// the first's other properties.
import { itemId } from './data.js'
import { copy, cut, tint } from './recipe.js'

const FACINGS = ['north', 'east', 'south', 'west']
const LITTER = FACINGS.flatMap((facing, turn) => [1, 2, 3, 4].map(amount => ({ facing, amount, turn })))

// 16 kinds of leaf litter on the two weighted pressure plates. A plate with a signal of 2 to 15
// looks like one with 1, lies as flat, and stays on any block leaf litter lies on.
const PLATES = ['heavy_weighted_pressure_plate', 'light_weighted_pressure_plate']
const plateOf = i => [PLATES[Math.floor(i / 14)], { power: String(2 + i % 14) }]

const plates = {
  show: LITTER.map(({ facing, amount }, i) => [['leaf_litter', { facing, segment_amount: String(amount) }], plateOf(i)]),
  clear: PLATES.flatMap(plate => Array.from({ length: 14 }, (_, i) => [[plate, { power: String(i + 2) }], [plate, { power: '1' }]]))
}

// A sapling grows from stage 1 on and shows nothing of it.
const sapling = {
  show: [[['torchflower', {}], ['oak_sapling', { stage: '1' }]]],
  clear: [[['oak_sapling', { stage: '1' }], ['oak_sapling', { stage: '0' }]]]
}

// The plates' state files. `model` names a model the way the version does.
function plateStates (model, up, down) {
  const files = {}
  for (const [p, plate] of PLATES.entries()) {
    const variants = { 'power=0': { model: up[p] } }
    for (let power = 1; power < 16; power++) {
      const look = power === 1 ? undefined : LITTER[p * 14 + power - 2]
      variants[`power=${power}`] = look
        ? { model: model(`leaf_litter_${look.amount}`), ...(look.turn ? { y: look.turn * 90 } : {}) }
        : { model: down[p] }
    }
    files[`assets/minecraft/blockstates/${plate}.json`] = { variants }
  }
  return files
}

// Leaf litter is a gray picture that newer clients color by the biome. This is a forest's color
// (textures/colormap/dry_foliage at x 76, y 112), as an older client can't color it.
const DRY_LEAVES = 0xA36D46

// The pictures both packs have. 1.13 renamed the folders to `block` and `item`.
const pictures = (blocks, items) => ({
  [`assets/refract/textures/${blocks}/leaf_litter.png`]: tint('block/leaf_litter', DRY_LEAVES),
  [`assets/refract/textures/${items}/leaf_litter.png`]: copy('item/leaf_litter'),
  [`assets/refract/textures/${blocks}/moss_block.png`]: copy('block/moss_block'),
  [`assets/refract/textures/${blocks}/torchflower.png`]: copy('block/torchflower')
})

// Leaf litter with `amount` of its quarters. Plates are drawn without transparency (their render
// layer is solid in every version), so the model is cut out along the picture's edges: the plugin
// puts a flat piece in `elements` for each stretch of the picture that isn't see-through. The
// quarters are Mojang's models': bit 0 is the north-west, 1 the south-west, 2 the south-east.
const QUARTERS = [0, 0b0001, 0b0011, 0b0111, 0b1111]
const litter = (amount, folder) => cut('block/leaf_litter', QUARTERS[amount], {
  textures: { all: `refract:${folder}/leaf_litter`, particle: `refract:${folder}/leaf_litter` }, elements: []
})

// 1.8 to 1.8.9. It has no way to tell two items of one ID and damage apart, so the only looks to
// spare are the infested blocks, which are sent as the blocks they look like.
const infested = (block, plain) => ({
  state: [[block, {}], [plain, {}]],
  item: [block, plain]
})
const COBBLESTONE = infested('infested_cobblestone', 'cobblestone')
const MOSSY = infested('infested_mossy_stone_bricks', 'mossy_stone_bricks')

const v47 = {
  protocol: 47,
  format: 1,
  show: [...plates.show, ...sapling.show, [['moss_block', {}], MOSSY.state[0]]],
  clear: [...plates.clear, ...sapling.clear, MOSSY.state],
  // [item, the item it is sent as]
  swaps: [['leaf_litter', 'infested_cobblestone'], ['moss_block', 'infested_mossy_stone_bricks'], COBBLESTONE.item, MOSSY.item],
  models: [],
  files: {
    ...pictures('blocks', 'items'),
    ...plateStates(name => `refract:${name}`, ['heavy_pressure_plate_up', 'light_pressure_plate_up'], ['heavy_pressure_plate_down', 'light_pressure_plate_down']),
    ...Object.fromEntries([1, 2, 3, 4].map(n => [`assets/refract/models/block/leaf_litter_${n}.json`, litter(n, 'blocks')])),
    'assets/minecraft/blockstates/oak_sapling.json': { variants: { 'stage=0': { model: 'oak_sapling' }, 'stage=1': { model: 'refract:torchflower' } } },
    'assets/refract/models/block/torchflower.json': { parent: 'block/cross', textures: { cross: 'refract:blocks/torchflower' } },
    'assets/minecraft/blockstates/mossy_brick_monster_egg.json': { variants: { normal: { model: 'refract:moss_block' } } },
    'assets/refract/models/block/moss_block.json': { parent: 'block/cube_all', textures: { all: 'refract:blocks/moss_block' } },
    'assets/minecraft/models/item/mossy_brick_monster_egg.json': { parent: 'item/mossy_cobblestone', textures: { all: 'refract:blocks/moss_block' } },
    'assets/minecraft/models/item/cobblestone_monster_egg.json': { parent: 'item/dead_bush', textures: { layer0: 'refract:items/leaf_litter' } }
  }
}

// 1.16.4 and 1.16.5. A note block looks the same whatever its instrument, note and signal. The
// client itself changes the instrument when the block under it changes, so a look takes one note
// and signal with every instrument.
const NOTES = Array.from({ length: 25 }, (_, n) => n).flatMap(note => [true, false].map(powered => ({ note: String(note), powered: String(powered) })))
const MOSS = { note: '1', powered: 'false' }
const isMoss = n => n.note === MOSS.note && n.powered === MOSS.powered

// Items are told apart by the number `custom_model_data` puts on the item they are shown as.
const generated = texture => ({ parent: 'minecraft:item/generated', textures: { layer0: texture } })
const override = (own, number, model) => ({ ...own, overrides: [{ predicate: { custom_model_data: number }, model }] })

/** The number for a 26.4 item: far above what servers use, and exact in the 32-bit float of 1.21.4. */
export const modelNumber = id => 14000000 + id
const number = name => modelNumber(itemId(name))

const v754 = {
  protocol: 754,
  format: 6,
  show: [...plates.show, ...sapling.show, [['moss_block', {}], ['note_block', { instrument: 'harp', ...MOSS }]]],
  clear: [...plates.clear, ...sapling.clear, [['note_block', {}], ['note_block', { note: '0', powered: 'false' }]]],
  swaps: [],
  models: ['leaf_litter', 'moss_block', 'torchflower', 'amethyst_shard'],
  files: {
    ...pictures('block', 'item'),
    'assets/refract/textures/item/amethyst_shard.png': copy('item/amethyst_shard'),
    ...plateStates(name => `refract:block/${name}`, PLATES.map(p => `minecraft:block/${p}`), PLATES.map(p => `minecraft:block/${p}_down`)),
    ...Object.fromEntries([1, 2, 3, 4].map(n => [`assets/refract/models/block/leaf_litter_${n}.json`, litter(n, 'block')])),
    'assets/minecraft/blockstates/oak_sapling.json': { variants: { 'stage=0': { model: 'minecraft:block/oak_sapling' }, 'stage=1': { model: 'refract:block/torchflower' } } },
    'assets/refract/models/block/torchflower.json': { parent: 'minecraft:block/cross', textures: { cross: 'refract:block/torchflower' } },
    'assets/minecraft/blockstates/note_block.json': { variants: Object.fromEntries(NOTES.map(n => [`note=${n.note},powered=${n.powered}`, { model: isMoss(n) ? 'refract:block/moss_block' : 'minecraft:block/note_block' }])) },
    'assets/refract/models/block/moss_block.json': { parent: 'minecraft:block/cube_all', textures: { all: 'refract:block/moss_block' } },
    // The items the four are shown as, with their usual look for any other number.
    'assets/minecraft/models/item/dead_bush.json': override(generated('minecraft:block/dead_bush'), number('leaf_litter'), 'refract:item/leaf_litter'),
    'assets/minecraft/models/item/green_wool.json': override({ parent: 'minecraft:block/green_wool' }, number('moss_block'), 'refract:block/moss_block'),
    'assets/minecraft/models/item/poppy.json': override(generated('minecraft:block/poppy'), number('torchflower'), 'refract:item/torchflower'),
    'assets/minecraft/models/item/quartz.json': override(generated('minecraft:item/quartz'), number('amethyst_shard'), 'refract:item/amethyst_shard'),
    'assets/refract/models/item/leaf_litter.json': generated('refract:item/leaf_litter'),
    'assets/refract/models/item/torchflower.json': generated('refract:block/torchflower'),
    'assets/refract/models/item/amethyst_shard.json': generated('refract:item/amethyst_shard')
  }
}

const withMeta = pack => ({
  ...pack,
  files: { 'pack.mcmeta': { pack: { pack_format: pack.format, description: 'Refract: newer blocks and items' } }, ...pack.files }
})

export const PACKS = [v47, v754].map(withMeta)
