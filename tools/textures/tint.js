// What colors the gray parts of a block, by the game's BlockColors class: the grass or the leaves of
// the biome, or one color everywhere.
const KINDS = Object.entries({
  grass: /^(grass_block|grass|short_grass|fern|potted_fern|tall_grass|large_fern|sugar_cane|bush|pink_petals|wildflowers)$/,
  leaves: /^((oak|jungle|acacia|dark_oak|mangrove)_leaves|vine)$/,
  litter: /^leaf_litter$/,
  own: /^(spruce_leaves|birch_leaves|lily_pad|redstone_wire|(attached_)?(pumpkin|melon)_stem|water|(water_)?cauldron|bubble_column)$/
})

/** What colors block `name`: a key of COLORS, `own` for something no other block has, or null. */
export function tintOf (name, facts) {
  if (!facts.tinted) return null
  const found = KINDS.find(([, names]) => names.test(name))
  if (!found) throw new Error(`nothing is known of what colors ${name}`)
  return found[0]
}

/**
 * One color for each, for a carrier the game doesn't color: grass and leaves of the plains, and the
 * litter of a forest (textures/colormap/dry_foliage at x 76, y 112).
 */
export const COLORS = { grass: 0x91BD59, leaves: 0x77AB2F, litter: 0xA36D46 }
