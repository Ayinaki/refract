import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import minecraftData from 'minecraft-data'
import { itemOf, turnsOf, words } from '../../../tools/displays/worn.mjs'

test('a stand wears the item of a block, turned as its model is on a head', () => {
  const models = {
    'item/stone': { parent: 'minecraft:block/stone' },
    'block/stone': {},
    'item/stairs': { parent: 'block/stairs' },
    'block/stairs': { display: { head: { rotation: [0, -90, 0] } } },
    'item/torch': { parent: 'item/generated' },
    'item/pot': { parent: 'builtin/entity', display: { head: { translation: [0, 16, 0] } } }
  }
  const placed = { variants: { 'half=top': { model: 'block/stairs', x: 180, y: 270 }, 'half=bottom': [{ model: 'block/stairs' }, { model: 'block/stairs', y: 90 }] } }
  const jar = {
    has: file => file === 'blockstates/stairs.json',
    json: file => file.startsWith('blockstates/') ? placed : models[file.slice('models/'.length, -'.json'.length)]
  }
  const half = { name: 'half', type: 'enum', num_values: 2, values: ['top', 'bottom'] }
  const wet = { name: 'waterlogged', type: 'bool', num_values: 2 }
  const block = (name, minStateId, maxStateId, states = []) => ({ name, minStateId, maxStateId, states })
  const items = ['air', 'stone', 'stairs', 'torch', 'zombie_head', 'pot'].map((name, id) => ({ id, name }))
  // In the order of their states. A word leaves out one state, and the item after the last one.
  assert.deepEqual(words([block('wall_torch', 6, 10), block('air', 0, 0), block('stone', 1, 1), block('stairs', 2, 5, [half, wet]), block('zombie_wall_head', 11, 11), block('pot', 12, 12), block('stone', 13, 13)], items, jar),
    { table: ['-', 'b1', '4l/1', '5f', 'h', 'f', 'b1'], turns: ['bb00'] })
  assert.equal(turnsOf(block('stairs', 0, 1, [half]), jar), 'b0')
  assert.equal(turnsOf(block('stone', 0, 0), jar), '')
  assert.throws(() => turnsOf(block('stairs', 0, 0), jar), /has 0 models/)
  // An upper slab has a model of its own, which isn't turned. The item is a lower one.
  const slabs = { has: () => true, json: () => ({ variants: { 'type=top': {}, 'type=bottom': {}, 'type=double': {} } }) }
  assert.equal(turnsOf(block('oak_slab', 0, 2, [{ name: 'type', type: 'enum', num_values: 3, values: ['top', 'bottom', 'double'] }]), slabs), '800')
  assert.throws(() => words([block('stone', 1, 1)], items, jar), /begins at 1, not 0/)
  assert.throws(() => itemOf('green_wall_banner', new Map()), /no item green_banner/)
  assert.equal(itemOf('lava', new Map()), undefined)
})

// Whether each block is drawn as the table says takes the game's own models: `worn.mjs --check`.
test('the engine has a word for every block of 1.19.4, with the right item and a turn for each state', () => {
  const { blocksArray, itemsArray } = minecraftData('1.19.4')
  const text = fs.readFileSync(new URL('../../../engine/steps/s761_762/worn.calx', import.meta.url), 'utf8')
  const table = text.match(/WORN: str = "(.+)"/)[1].split(' ')
  const turns = text.match(/TURNS: str = "(.+)"/)[1].split(' ')
  const ids = new Map(itemsArray.map(i => [i.name, i.id]))
  const blocks = blocksArray.toSorted((a, b) => a.minStateId - b.minStateId)
  assert.equal(table.length, blocks.length)
  let last = -1
  blocks.forEach((block, i) => {
    const [, states, kind, item, turn] = table[i].match(/^(\d*)([-hfbrtl])(\d*)(?:\/(\d+))?$/)
    const count = Number(states || 1)
    assert.equal(count, block.maxStateId - block.minStateId + 1, block.name)
    if (turn) assert.equal(count % turns[turn - 1].length, 0, block.name)
    const wanted = itemOf(block.name, ids)
    assert.equal(kind === '-', !wanted, block.name)
    if (!wanted) return
    last = item ? Number(item) : last + 1
    assert.equal(last, ids.get(wanted), block.name)
  })
})
