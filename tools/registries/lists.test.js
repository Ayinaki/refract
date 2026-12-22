import assert from 'node:assert/strict'
import test from 'node:test'
import { KINDS, load, parse, write } from './lists.mjs'

test('what is written is read again, holes and all', () => {
  const a = ['air', 'stone', , , 'dirt', 'sand'], b = ['air', 'granite', 'stone', , 'dirt', 'clay', , , 'sand'], c = ['stone', 'sand']
  const read = parse(write('block', [[47, '1.8.9', a], [107, '1.9', b], [108, '1.9.1', b], [109, '1.9.2', c]]))
  assert.deepEqual([...read.keys()], [47, 107, 108, 109])
  for (const [protocol, list] of [[47, a], [107, b], [108, b], [109, c]]) assert.deepEqual(read.get(protocol).list, Array.from(list))
})

test('only what changed is written', () => {
  const text = write('item', [[47, '1.8.9', ['air', 'stone', 'dirt']], [107, '1.9', ['air', 'stone', 'grass', 'dirt']]])
  assert.match(text, /= 107 1\.9\nat 2 put grass\n$/)
})

test('each kind has its newest names', () => {
  const last = { block: 'air', item: 'air', entity_type: 'player', particle: 'flame', sound: 'ambient.cave', effect: 'speed' }
  for (const kind of KINDS) {
    const lists = load(kind)
    if (last[kind]) assert.ok(lists.get(779).list.includes(last[kind]), kind)
    for (const [protocol, { list }] of lists) {
      const names = list.filter(Boolean)
      if (kind !== 'object_type') assert.equal(new Set(names).size, names.length, `${kind} ${protocol} has a name twice`)
    }
  }
})
