import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { embedded, inputs, resolve, runs } from './build.js'
import { CLIENTS, meta } from './clients.js'
import { Files } from './files.js'
import { faults } from './verify.js'

const HERE = new URL('./', import.meta.url)
const engine = name => new URL(`../../engine/gen/${name}`, import.meta.url)
const made = JSON.parse(fs.readFileSync(new URL('made.json', HERE), 'utf8'))

test('the packs are made from what is here now', () => {
  assert.equal(made.inputs, inputs(), 'run node tools/textures/build.js')
  const [recipe, looks] = ['textures.bin', 'looks.bin'].map(f => fs.readFileSync(engine(f)))
  assert.equal(fs.readFileSync(engine('looks.calx'), 'utf8').replaceAll('\r\n', '\n'), embedded(recipe.length, looks.length))
  // The engine's table names the packs by the SHA-1s written down here.
  for (const { sha1 } of made.packs) assert.ok(looks.includes(Buffer.from(sha1, 'hex')), sha1)
})

test('every item a game from 1.14 on lacks has a look', () => {
  const all = CLIENTS.filter(c => c.protocols[0] >= 477)
  assert.deepEqual(made.packs.filter(p => p.protocols[0] >= 477).map(p => p.version), all.map(c => c.version))
  for (const p of made.packs.filter(p => p.protocols[0] >= 477)) assert.equal(p.items, p.missingItems, p.version)
})

test('the page about blocks has the counts of the packs', () => {
  const page = fs.readFileSync(new URL('../../docs/BLOCK_LOOKS.md', import.meta.url), 'utf8')
  const rows = page.split('\n').filter(l => / \| \*\*\d+\*\* \| /.test(l)).map(l => l.split('|').slice(1, -1).map(c => c.trim()))
  const packs = made.packs.filter(p => p.blocks)
  assert.ok(packs.length)
  assert.deepEqual(packs.map(p => p.version), CLIENTS.filter(c => c.blocks).map(c => c.version))
  for (const [i, { version, blocks: b }] of packs.entries()) {
    const [name, missing, shown, ...rest] = rows[i]
    assert.ok(name.endsWith(version), `${name} is ${version}`)
    assert.deepEqual([Number(missing), shown, rest.at(-1)], [b.missing, `**${b.shown}**`, `${b.used} of ${b.spare}`])
    const left = Object.values(b.left).reduce((n, m) => n + m, 0)
    assert.equal(rest.slice(0, -1).reduce((n, c) => n + Number(c), 0), left)
    assert.equal(b.shown + left, b.missing)
  }
})

test('nothing of Mojang\'s is here, and it is fetched from them', () => {
  const recipe = fs.readFileSync(engine('textures.bin')).toString('latin1')
  assert.match(recipe.slice(0, 200), /https:\/\/piston-data\.mojang\.com\/v1\/objects\/[0-9a-f]{40}\/client\.jar/)
  assert.equal(recipe.indexOf('PNG'), -1)
  const here = fs.readdirSync(HERE, { recursive: true }).filter(f => /\.(png|jar|zip|class)$/.test(f))
  assert.deepEqual(here, [])
})

test('a game is told its own format, in the words it knows', () => {
  assert.deepEqual(Object.keys(meta(6).pack), ['pack_format', 'description'])
  assert.deepEqual(Object.keys(meta(69).pack), ['min_format', 'max_format', 'description'])
})

test('what a pack lacks is found', () => {
  const zip = files => ({ files: new Map(Object.keys(files).map(f => [`assets/minecraft/${f}`, {}])), readPath: p => Buffer.from(JSON.stringify(files[p.slice(17)])) })
  const client = zip({ 'textures/item/there.png': null, 'atlases/a.json': { sources: [{ textures: ['trims/x'], permutations: { gold: 'y' } }] } })
  const look = (model, protocol = 754) => faults(zip({ 'models/item/a.json': model }), client, protocol)
  assert.deepEqual(look({ parent: 'builtin/generated', textures: { layer0: 'item/there', layer1: 'minecraft:trims/x_gold' } }), [])
  assert.match(look({ parent: 'item/none' })[0], /item\/none, which is nowhere/)
  assert.match(look({ textures: { layer0: 'item/none' } })[0], /which is nowhere/)
  assert.match(look({ textures: { layer0: { sprite: 'item/there' } } })[0], /no text/)
  assert.deepEqual(look({ textures: { layer0: { sprite: 'item/there' } } }, 775), [])
  assert.match(look({ elements: [{ from: [0, 0, 0], to: [1, 1, 1], faces: {}, rotation: { angle: 30, axis: 'x' } }] })[0], /turned by 30/)
})

const jar = files => {
  const texts = new Map(Object.entries(files).map(([f, json]) => [`models/${f}.json`, JSON.stringify(json)]))
  return { has: f => texts.has(f), read: f => Buffer.from(texts.get(f)), json: f => JSON.parse(texts.get(f)) }
}

test('a model that reaches far out of its block has no soft shadow', () => {
  const petal = (angle, own) => ({ elements: [{ from: [8, 15.7, 0], to: [24, 15.7, 16], faces: {}, rotation: { origin: [8, 16, 0], axis: 'z', angle } }], ...own })
  const newest = jar({ 'block/far': petal(-22.5), 'block/up': petal(-90), 'block/said': petal(0, { ambientocclusion: true }) })
  const files = new Files(newest, jar({}), 754)
  const edits = name => { files.model(name); return files.files.get(`assets/minecraft/models/${name}.json`).edits }
  assert.deepEqual(edits('block/far'), [[1, 0, '"ambientocclusion": false,']])
  assert.equal(edits('block/up'), undefined)
  assert.equal(edits('block/said'), undefined)
})

test('what is made of a model that has changed shape since gets the newer one', () => {
  const bed = height => ({ elements: [{ from: [0, 0, 0], to: [16, height, 16], faces: {} }] })
  const newest = jar({ 'block/bed': bed(2), 'block/same': bed(1), 'block/a': { parent: 'minecraft:block/bed' }, 'block/b': { parent: 'block/same' } })
  const files = new Files(newest, jar({ 'block/bed': bed(1), 'block/same': bed(1) }), 763)
  files.model('block/a')
  files.model('block/b')
  assert.deepEqual([...files.files.keys()].sort(), ['assets/minecraft/models/block/a.json', 'assets/minecraft/models/block/b.json', 'assets/refract/models/block/bed.json'])
  assert.match(JSON.stringify(files.files.get('assets/minecraft/models/block/a.json').edits), /refract:block\/bed/)
  assert.equal(files.files.get('assets/minecraft/models/block/b.json').kind, 1)
})

test('runs and pairs say the same', () => {
  const pairs = [[1, 9], [2, 9], [3, 9], [7, 20], [8, 21], [9, 22], [10, 5]]
  const back = runs(pairs).flatMap(([first, count, target, step]) => Array.from({ length: count }, (_, i) => [first + i, target + i * step]))
  assert.deepEqual(back, pairs)
  assert.throws(() => resolve([[['stone', {}], ['dirt', {}]], [['stone', {}], ['gravel', {}]]]), /two states/)
  assert.throws(() => resolve([[['leaf_litter', { facing: 'up' }], ['dirt', {}]]]), /no facing=up/)
})
