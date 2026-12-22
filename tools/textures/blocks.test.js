// What decides which newer block an older client shows on which of its states. None of the games is here,
// so the blocks are made up: the rules are the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { carriers } from './carriers.js'
import { match } from './match.js'
import { shownOn } from './shown.js'
import { strangers } from './verify.js'

const CUBE = [[0, 0, 0, 16, 16, 16]]
const FACE = { texture: '#all' }
const FACES = Object.fromEntries(['down', 'up', 'north', 'south', 'west', 'east'].map(side => [side, FACE]))

const is = (own = {}) => Object.freeze({ collision: CUBE, outline: CUBE, light: 0, dims: 15, solid: true, hard: 1, moved: false, key: JSON.stringify(own), ...own })
const facts = own => ({ class: 'Block', does: {}, sound: 'stone', friction: 0.6, layer: 'solid', tool: false, dug: ['pickaxe'], ...own })

/** A game with `blocks`: name => { class, states: {property: values}, look(props), is(props), ...facts }. */
function game (blocks) {
  const files = new Map()
  const known = new Map()
  const list = []
  let next = 0
  for (const [name, { states = {}, look = () => name, is: at = () => is(), ...own }] of Object.entries(blocks)) {
    const names = Object.keys(states)
    let all = [{}]
    for (const n of names) all = all.flatMap(p => states[n].map(v => ({ ...p, [n]: v })))
    const first = next
    next += all.length
    list.push({ name, minStateId: first, maxStateId: next - 1, states: names.map(n => ({ name: n, type: 'enum', values: states[n], num_values: states[n].length })) })
    known.set(name, { ...facts(own), first, at: n => at(all[n]) })
    files.set(`blockstates/${name}.json`, { variants: Object.fromEntries(all.map(p => [Object.entries(p).map(e => e.join('=')).join(','), { model: `block/${look(p)}` }])) })
    for (const p of all) files.set(`models/block/${look(p)}.json`, { textures: { all: `block/${look(p)}` }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: FACES }] })
  }
  const paths = new Map([...files].map(([f, json]) => [`assets/minecraft/${f}`, json]))
  return { list, facts: known, jar: { files: paths, has: f => files.has(f), json: f => files.get(f), readPath: p => JSON.stringify(paths.get(p)) } }
}

const spareOf = g => carriers(g.jar, g.facts, g.list)
const look = (own = {}) => ({ drawn: own.name ?? 'new', props: {}, wet: false, is: is(), opaque: true, usual: true, shape: { shape: 'cube', veil: 0 }, states: [0], ...own })
const block = (name, looks, own = {}) => ({ name, looks, facts: facts(own) })
const now = { block: 'stone', props: {}, is: is(), facts: facts(), wet: false }

const TARGET = { class: 'TargetBlock', states: { power: ['0', '1', '2', '3'] } }

test('a state that looks and acts like another is spare, and real blocks go as the idle one', () => {
  const { spare } = spareOf(game({ stone: {}, target: TARGET }))
  assert.deepEqual(spare.map(s => [s.id, s.to]), [[2, 1], [3, 1], [4, 1]])
})

test('a state is not spare if anything about it shows', () => {
  const two = own => spareOf(game({ target: { ...TARGET, ...own } })).spare.map(s => s.props.power)
  assert.deepEqual(two({ look: p => p.power === '3' ? 'lit' : 'target' }), ['1', '2'])
  assert.deepEqual(two({ is: p => is(p.power === '3' ? { light: 7 } : {}) }), ['1', '2'])
  assert.deepEqual(two({ is: p => is(p.power === '3' ? { hard: 9 } : {}) }), ['1', '2'])
  assert.deepEqual(two({ class: 'Block' }), [])
})

test('a block with something inside goes as the plain one, also when that one is spare itself', () => {
  const door = { class: 'DoorBlock', states: { powered: ['true', 'false'] }, look: () => 'door' }
  const { spare } = spareOf(game({ copper_door: door, waxed_copper_door: door, infested_stone: { look: () => 'stone' }, stone: {} }))
  assert.deepEqual(spare.map(s => [s.id, s.to]).sort((a, b) => a[0] - b[0]), [[0, 1], [2, 1], [3, 1], [4, 5]])
})

test('blocks get a look in their order, all of it or none', () => {
  const { spare } = spareOf(game({ target: TARGET }))
  const three = ['a', 'b', 'c'].map(name => look({ name }))
  const found = match([block('one', [look({ name: 'x' })]), block('three', three), block('two', three.slice(0, 2))], spare, () => now, 754)
  assert.deepEqual(found.shown.map(s => s.block.name), ['one', 'two'])
  assert.deepEqual(found.left.map(l => [l.block.name, l.why]), [['three', 'room']])
  assert.equal(new Set(found.shown.flatMap(s => s.looks.map(l => l.carrier.id))).size, 3)
  assert.equal(found.free.length, 0)
})

test('what is drawn alike shares a state', () => {
  const { spare } = spareOf(game({ target: TARGET }))
  const { shown, free } = match([block('copper', [look({ name: 'x' })]), block('waxed_copper', [look({ name: 'x' })])], spare, () => now, 754)
  assert.equal(shown[0].looks[0].carrier, shown[1].looks[0].carrier)
  assert.equal(free.length, 2)
})

test('no carrier is worse than the stand-in where the player would feel it', () => {
  const why = (carrier, wanted, own = {}, protocol = 754) => match([block('new', [look(wanted)], own)], spareOf(game({ target: { ...TARGET, ...carrier } })).spare, () => ({ ...now, is: wanted.is ?? now.is }), protocol).left[0]?.why
  assert.equal(why({}, {}), undefined)
  // To fall through what the server has, or bump into what it hasn't.
  assert.equal(why({ is: () => is({ collision: [], solid: false }) }, {}), 'shape')
  assert.equal(why({ is: () => is({ solid: false }) }, { is: is({ collision: [] }), opaque: false, shape: { shape: 'planes', veil: 0 } }), 'shape')
  // Holes would be black.
  assert.equal(why({ is: () => is({ solid: false }) }, { opaque: false, shape: { shape: 'clear cube', veil: 1 } }), 'clear')
  assert.equal(why({ is: () => is({ solid: false }), layer: 'cutout' }, { opaque: false, shape: { shape: 'clear cube', veil: 1 } }), undefined)
  assert.equal(why({}, { is: is({ light: 15 }) }), 'light')
  assert.equal(why({ is: () => is({ hard: 50 }) }, {}), 'slow')
  // From 1.19 on nobody finishes the dig of a block that breaks at a touch.
  assert.equal(why({ is: () => is({ hard: 0 }) }, {}, {}, 754), undefined)
  assert.equal(why({ is: () => is({ hard: 0 }) }, {}, {}, 767), 'quick')
})

test('a pack that changes a real block, or misses a look, is found', () => {
  const g = game({ target: TARGET })
  const newest = game({ sulfur: {} })
  const { spare } = spareOf(g)
  const shown = [{ block: { name: 'sulfur' }, looks: [{ look: { props: {} }, carrier: spare[0] }] }]
  const said = variants => {
    const files = new Map(Object.entries({
      'assets/minecraft/blockstates/target.json': { variants },
      'assets/minecraft/models/block/sulfur.json': newest.jar.json('models/block/sulfur.json')
    }))
    return strangers({ files, readPath: p => files.has(p) ? JSON.stringify(files.get(p)) : undefined }, g.jar, newest.jar, shown, g.list)
  }
  const model = 'minecraft:block/sulfur'
  assert.deepEqual(said({ 'power=1': { model } }), [])
  assert.match(said({ 'power=2': { model } }).join(), /"power":"1".* isn't drawn as sulfur.*"power":"2".* isn't drawn as the client does/s)
  assert.match(said({ 'power=1': { model }, 'power=9': { model } }).join(), /the block is never power=9/)
  assert.match(said({}).join(), /isn't drawn as sulfur/)
})

test('every look in the engine\'s table has a state no real block has', () => {
  for (const protocol of [47, 754, 767]) {
    const { looks, real } = shownOn(protocol)
    assert.ok(looks.length > 0)
    const lent = new Set(real.map(p => p[0]))
    for (const [id, carrier] of looks) assert.ok(id !== carrier && lent.has(carrier) || looks.some(l => l[0] === carrier))
    for (const [id, twin] of real) assert.ok(!lent.has(twin), `${id} goes as ${twin}, which goes as another`)
  }
})
