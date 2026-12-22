// Writes lib/item-facts.json: what every item of the newest version is and does, in a line each. It reads
// the reports Mojang's server makes of itself:
//
//   java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports --server --output generated
//   node bin/item-facts.js generated
import fs from 'node:fs'
import path from 'node:path'

const [generated] = process.argv.slice(2)
if (!generated) throw new Error('usage: item-facts.js <folder with reports/ and data/>')
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(generated, ...parts), 'utf8'))
const bare = s => s.replace(/^minecraft:/, '')
const blocks = new Set(Object.keys(read('reports', 'blocks.json')).map(bare))
const ids = Object.entries(read('reports', 'registries.json')['minecraft:item'].entries)
  .sort((a, b) => a[1].protocol_id - b[1].protocol_id).map(([name]) => bare(name))
// The tool that digs a block best, which is also the best sign of what it is made of.
const DIGS = {}
const members = name => read('data', 'minecraft', 'tags', 'block', `${name}.json`).values
  .flatMap(v => v.startsWith('#') ? members(bare(v.slice(1))) : bare(v))
for (const tool of ['pickaxe', 'axe', 'shovel', 'hoe']) for (const block of members(`mineable/${tool}`)) DIGS[block] ??= tool
// Items that place a block of another name.
const PLACES = /_seeds$|^(redstone|string|carrot|potato|cocoa_beans|sweet_berries|glow_berries|pitcher_pod|nether_wart|resin_clump)$/
const facts = {}
for (const name of ids) {
  const { components: c } = read('reports', 'minecraft', 'components', 'item', `${name}.json`)
  const get = key => c[`minecraft:${key}`]
  const label = get('item_name')?.translate
  facts[name] = {
    key: label,
    ...(get('max_stack_size') !== 64 && { stack: get('max_stack_size') }),
    ...(get('max_damage') && { wears: get('max_damage') }),
    ...((blocks.has(name) && label?.startsWith('block.')) || PLACES.test(name) ? { block: true, ...(DIGS[name] && { digs: DIGS[name] }) } : {}),
    ...(get('consumable') && { consumed: get('consumable').animation ?? 'eat' }),
    ...(get('equippable') && { slot: get('equippable').slot, ...(get('equippable').swappable === false && { swaps: false }) })
  }
}
const lines = Object.entries(facts).map(([name, f]) => `  ${JSON.stringify(name)}: ${JSON.stringify(f)}`)
fs.writeFileSync(new URL('../lib/item-facts.json', import.meta.url), `{\n${lines.join(',\n')}\n}\n`)
console.log(lines.length, 'items')
