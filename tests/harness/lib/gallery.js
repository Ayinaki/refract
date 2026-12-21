// Only run on a throwaway flat world. The exhibit is outside the spawn chunks.
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { loadVersion } from './versions.js'

const { dataDir } = loadVersion(779, { prefer: 'supplement' })
const registry = name => JSON.parse(fs.readFileSync(path.join(dataDir, name + '.json'), 'utf8'))
const aquatic = new Set('axolotl cod dolphin glow_squid nautilus pufferfish salmon squid tadpole tropical_fish zombie_nautilus'.split(' '))
const residents = new Set(['bat', 'villager', 'wandering_trader', 'strider'])
export const blocks = registry('blocks').map(({ name }, i) => ({
  name, x: 219 + 2 * (i % 37), y: -56, z: 219 + 2 * Math.floor(i / 37)
}))
export const biomes = registry('biomes').map(({ name }, i) => ({
  name, x: 220 + 4 * (i % 17), y: -56, z: 224 + 16 * Math.floor(i / 17)
}))
export const animals = registry('entities')
  .filter(e => e.category === 'Passive mobs' || residents.has(e.name))
  .map(({ name }, i) => ({
    name, x: 240 + 6 * (i % 7), y: -46, z: 240 + 6 * Math.floor(i / 7)
  }))

export function * placements () {
  // A glass case prevents fluids from reaching adjacent samples. Strict placement keeps
  // unsupported plants and technical blocks intact without neighbouring block updates.
  yield 'fill 216 -57 216 295 -57 295 smooth_quartz'
  yield 'fill 218 -56 218 292 -55 290 glass strict'
  for (const { x, y, z, name } of blocks) {
    if (name === 'glass') continue // already placed by the case
    const properties = name.endsWith('_leaves') ? '[persistent=true]' : ''
    yield `setblock ${x} ${y} ${z} minecraft:${name}${properties} strict`
  }
  // Cover the inspection level and the fixed Y slice used by old 2D biome columns.
  for (const { x, z, name } of biomes) yield `fillbiome ${x} -60 ${z} ${x + 3} 71 ${z + 15} minecraft:${name}`
  yield 'fill 236 -47 236 280 -47 280 smooth_quartz'
  yield 'fill 237 -46 237 279 -43 279 glass'
  for (const { name, x, y, z } of animals) {
    yield `fill ${x - 2} ${y} ${z - 2} ${x + 2} ${y + 3} ${z + 2} air`
    if (aquatic.has(name)) yield `fill ${x - 2} ${y} ${z - 2} ${x + 2} ${y + 1} ${z + 2} water`
    yield `summon minecraft:${name} ${x + 0.5} ${y} ${z + 0.5} {NoAI:1b,Silent:1b,Invulnerable:1b,PersistenceRequired:1b,Tags:["refract_gallery"]}`
  }
  yield 'fill 237 -42 237 279 -42 279 glass'
  yield 'fill 255 -42 255 257 -42 257 sea_lantern'
}

export async function installGallery (server) {
  server.command('forceload add 208 208 303 303')
  await sleep(1100)
  try {
    let n = 0
    for (const command of placements()) {
      server.command(command)
      if (++n % 64 === 0) await sleep(65)
    }
    const offset = server.proc.lines.length
    server.command('execute if block 256 -42 256 sea_lantern')
    for (let i = 0; i < 100; i++) {
      if (server.proc.lines.slice(offset).some(l => l.includes('Test passed'))) return
      await sleep(100)
    }
    throw new Error('Gallery placement sentinel missing')
  } finally {
    server.command('forceload remove 208 208 303 303')
  }
}

// minecraft-data uses 1.9's block list for 1.10. Only label the five actual
// 1.10 wire IDs missing there, never infer a name from the expected sample.
export function blockName (protocol, id) {
  if (protocol === 210 && id >= 213 && id <= 217) {
    return ['magma', 'nether_wart_block', 'red_nether_brick', 'bone_block', 'structure_void'][id - 213]
  }
  return '#' + id
}

// The 1.10 dataset is also missing the polar bear (living entity type 102).
export function mobName (protocol, entity) {
  return protocol === 210 && entity.entityType === 102 ? 'polar_bear' : entity.name
}

const airBlocks = new Set(['air', 'cave_air', 'void_air'])

// The dynamic biome registry can keep newer names down to 1.16.2.
// Earlier clients need a named substitute in their fixed biome list.
function expectedSamples (protocol) {
  const spike = protocol >= 755 ? 'pointed_dripstone' : 'cobblestone_wall'
  return {
    animals: { happy_ghast: protocol >= 771 ? 'happy_ghast' : protocol >= 315 ? 'ghast' : 'Ghast' },
    blocks: {
      calcite_pillar: protocol >= 778 ? 'calcite_pillar' : protocol >= 393 ? 'quartz_pillar' : 'quartz_block',
      icicle: protocol >= 778 ? 'icicle' : spike,
      sulfur_spike: protocol >= 776 ? 'sulfur_spike' : spike
    },
    biomes: protocol >= 751 ? {} : {
      dappled_forest: 'forest', cherry_grove: 'flower_forest', pale_garden: 'dark_forest',
      ice_caves: 'snowy_tundra', lush_caves: 'jungle'
    }
  }
}

export function auditGallery (protocol, seen) {
  const samplesByGroup = expectedSamples(protocol)
  const issues = []
  const counts = {}
  const air = []
  if (!seen?.ready) issues.push('Landing platform missing')
  for (const [group, samples] of Object.entries({ blocks, biomes, animals })) {
    const names = new Set()
    let received = 0
    for (const { name } of samples) {
      const actual = seen?.[group]?.[name]
      if (!actual || actual.startsWith('#') || actual === 'unknown') {
        issues.push(`${group}.${name} missing or unknown (${actual})`)
        continue
      }
      const expected = protocol === 779 || (group === 'biomes' && protocol >= 751) ? name : samplesByGroup[group][name]
      if (expected && actual !== expected) issues.push(`${group}.${name} became ${actual}, expected ${expected}`)
      if (group === 'blocks') {
        const wasAir = airBlocks.has(name)
        const isAir = airBlocks.has(actual)
        if (!wasAir && isAir) air.push(name)
        if (protocol !== 779 && wasAir !== isAir) issues.push(`blocks.${name} became ${actual}`)
      }
      names.add(actual)
      received++
    }
    counts[group] = { received, distinct: names.size }
  }
  return { counts, air, issues }
}
