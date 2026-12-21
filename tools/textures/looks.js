// Blocks shown by hand so far, on 1.8.9 and 1.16.5: what each pack shows, and on what. How the
// carriers were chosen is in docs/dev/LEGACY_TEXTURES.md.
//
// A *carrier* is a block state the client has twice: two states that look, and act, the same. The
// engine sends real blocks as one of the two (`clear`) and the stand-in as the other (`show`), and
// the pack gives that other one a look of its own. Both lists hold pairs of [block, properties] in
// 26.4's names: every state of the first that has the properties is sent as the second, which keeps
// the first's other properties.
import { copy, cut, text, tint } from './files.js'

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
function plateStates (files, model, up, down) {
  for (const [p, plate] of PLATES.entries()) {
    const variants = { 'power=0': { model: up[p] } }
    for (let power = 1; power < 16; power++) {
      const look = power === 1 ? undefined : LITTER[p * 14 + power - 2]
      variants[`power=${power}`] = look
        ? { model: model(`leaf_litter_${look.amount}`), ...(look.turn ? { y: look.turn * 90 } : {}) }
        : { model: down[p] }
    }
    files.put(`assets/minecraft/blockstates/${plate}.json`, text({ variants }))
  }
}

// Leaf litter is a gray picture that newer clients color by the biome. This is a forest's color
// (textures/colormap/dry_foliage at x 76, y 112), as an older client can't color it.
const DRY_LEAVES = 0xA36D46

// Leaf litter with `amount` of its quarters. Plates are drawn without transparency (their render
// layer is solid in every version), so the model is cut out along the picture's edges: the plugin
// puts a flat piece in `elements` for each stretch of the picture that isn't see-through. The
// quarters are Mojang's models': bit 0 is the north-west, 1 the south-west, 2 the south-east.
const QUARTERS = [0, 0b0001, 0b0011, 0b0111, 0b1111]
function litter (files, folder) {
  const LEAVES = 'textures/block/leaf_litter.png'
  files.put(`assets/refract/textures/${folder}/leaf_litter.png`, tint(LEAVES, DRY_LEAVES))
  for (const amount of [1, 2, 3, 4]) {
    files.put(`assets/refract/models/block/leaf_litter_${amount}.json`, cut(LEAVES, QUARTERS[amount], {
      textures: { all: `refract:${folder}/leaf_litter`, particle: `refract:${folder}/leaf_litter` }, elements: []
    }))
  }
}

// 1.8 to 1.8.9. It has no way to tell two items of one ID and damage apart, so the only looks to
// spare are the infested blocks, which are sent as the blocks they look like.
const COBBLESTONE = ['infested_cobblestone', 'cobblestone']
const MOSSY = ['infested_mossy_stone_bricks', 'mossy_stone_bricks']

function v1_8 (files) {
  const own = (path, json) => files.put(`assets/${path}.json`, text(json))
  // 1.13 renamed the folders to `block` and `item`.
  for (const [to, from] of [['items/leaf_litter', 'item/leaf_litter'], ['blocks/moss_block', 'block/moss_block'], ['blocks/torchflower', 'block/torchflower']]) {
    files.put(`assets/refract/textures/${to}.png`, copy(`textures/${from}.png`))
  }
  litter(files, 'blocks')
  plateStates(files, name => `refract:${name}`, ['heavy_pressure_plate_up', 'light_pressure_plate_up'], ['heavy_pressure_plate_down', 'light_pressure_plate_down'])
  own('minecraft/blockstates/oak_sapling', { variants: { 'stage=0': { model: 'oak_sapling' }, 'stage=1': { model: 'refract:torchflower' } } })
  own('refract/models/block/torchflower', { parent: 'block/cross', textures: { cross: 'refract:blocks/torchflower' } })
  own('minecraft/blockstates/mossy_brick_monster_egg', { variants: { normal: { model: 'refract:moss_block' } } })
  own('refract/models/block/moss_block', { parent: 'block/cube_all', textures: { all: 'refract:blocks/moss_block' } })
  own('minecraft/models/item/mossy_brick_monster_egg', { parent: 'item/mossy_cobblestone', textures: { all: 'refract:blocks/moss_block' } })
  own('minecraft/models/item/cobblestone_monster_egg', { parent: 'item/dead_bush', textures: { layer0: 'refract:items/leaf_litter' } })
  return {
    show: [...plates.show, ...sapling.show, [['moss_block', {}], [MOSSY[0], {}]]],
    clear: [...plates.clear, ...sapling.clear, [[MOSSY[0], {}], [MOSSY[1], {}]]],
    // [item, the item it is sent as]
    swaps: [['leaf_litter', COBBLESTONE[0]], ['moss_block', MOSSY[0]], COBBLESTONE, MOSSY]
  }
}

// 1.16.2 to 1.16.5. A note block looks the same whatever its instrument, note and signal. The
// client itself changes the instrument when the block under it changes, so a look takes one note
// and signal with every instrument.
const NOTES = Array.from({ length: 25 }, (_, n) => n).flatMap(note => [true, false].map(powered => ({ note: String(note), powered: String(powered) })))
const MOSS = { note: '1', powered: 'false' }

function v1_16 (files) {
  litter(files, 'block')
  plateStates(files, name => `refract:block/${name}`, PLATES.map(p => `minecraft:block/${p}`), PLATES.map(p => `minecraft:block/${p}_down`))
  for (const m of ['block/moss_block', 'block/torchflower']) files.model(m)
  files.put('assets/minecraft/blockstates/oak_sapling.json', text({ variants: { 'stage=0': { model: 'minecraft:block/oak_sapling' }, 'stage=1': { model: 'minecraft:block/torchflower' } } }))
  files.put('assets/minecraft/blockstates/note_block.json', text({
    variants: Object.fromEntries(NOTES.map(n => [`note=${n.note},powered=${n.powered}`, {
      model: n.note === MOSS.note && n.powered === MOSS.powered ? 'minecraft:block/moss_block' : 'minecraft:block/note_block'
    }]))
  }))
  return {
    show: [...plates.show, ...sapling.show, [['moss_block', {}], ['note_block', { instrument: 'harp', ...MOSS }]]],
    clear: [...plates.clear, ...sapling.clear, [['note_block', {}], ['note_block', { note: '0', powered: 'false' }]]],
    swaps: []
  }
}

export const BLOCKS = { '1.8.9': v1_8, '1.16.5': v1_16 }
