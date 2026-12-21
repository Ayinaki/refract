import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { expected, resolve, runs } from './build.js'
import { PACKS } from './looks.js'
import { texturesOf } from './recipe.js'

const jar = JSON.parse(fs.readFileSync(new URL('./jar.json', import.meta.url), 'utf8'))
const engine = name => new URL(`../../engine/gen/${name}`, import.meta.url)

const isJson = f => f.kind === undefined
const texts = (files, pattern) => Object.entries(files).filter(([p]) => pattern.test(p)).map(([p, f]) => [p, isJson(f) ? f : f.json])

// Every `refract:` model a JSON file names, whatever it is nested in.
function models (json) {
  if (!json || typeof json !== 'object') return []
  return Object.entries(json).flatMap(([k, v]) => {
    if (k === 'textures') return []
    if (typeof v === 'string') return ['model', 'parent'].includes(k) && v.startsWith('refract:') ? [v.slice(8)] : []
    return models(v)
  })
}

test('the engine has the table and the recipe these lists give', () => {
  const want = expected()
  assert.equal(fs.readFileSync(engine('looks.calx'), 'utf8').replaceAll('\r\n', '\n'), want.table)
  assert.ok(fs.readFileSync(engine('textures.bin')).equals(want.recipe))
})

test('every model and texture a pack names is in it', () => {
  for (const { files, protocol } of PACKS) {
    for (const [path, json] of texts(files, /\/(blockstates|models)\/.*\.json$/)) {
      // 1.8 looks for the models of block states in the block folder by itself.
      const folder = path.includes('/blockstates/') && protocol < 393 ? 'models/block/' : 'models/'
      for (const name of models(json)) {
        assert.ok(files[`assets/refract/${folder}${name}.json`], `${protocol}: ${path} names ${name}`)
      }
      for (const texture of Object.values(json.textures ?? {}).filter(t => t.startsWith('refract:'))) {
        const name = texture.slice(8)
        assert.ok(files[`assets/refract/textures/${name}.png`], `${protocol}: ${path} wants ${name}.png`)
      }
    }
  }
})

test('every state of a block a pack restyles has a look', () => {
  for (const { files } of PACKS) {
    for (const [path, json] of texts(files, /minecraft\/blockstates\//)) {
      const want = path.includes('pressure_plate') ? 16 : path.includes('sapling') ? 2 : path.includes('note_block') ? 50 : 1
      assert.equal(Object.keys(json.variants).length, want, path)
    }
  }
})

test('every picture is fetched from Mojang, and nothing of theirs is here', () => {
  assert.match(jar.url, /^https:\/\/piston-data\.mojang\.com\/v1\/objects\/[0-9a-f]{40}\/client\.jar$/)
  for (const { files } of PACKS) {
    for (const [path, f] of Object.entries(files)) {
      if (path.endsWith('.png')) assert.ok(f.texture && jar.files.some(t => t.name === f.texture), path)
      else assert.match(path, /^(pack\.mcmeta|assets\/(minecraft|refract)\/(blockstates|models)\/.*\.json)$/)
    }
  }
  assert.deepEqual(jar.files.map(f => f.name).sort(), texturesOf(PACKS).sort())
  const here = fs.readdirSync(new URL('.', import.meta.url), { recursive: true }).filter(f => /\.(png|jar|zip|class)$/.test(f))
  assert.deepEqual(here, [])
})

test('the parts to fetch are small and hold every texture', () => {
  for (const { from, to, files } of jar.parts) {
    assert.ok(to - from <= 256 * 1024)
    assert.equal(jar.files.filter(f => f.from >= from && f.from + f.packed <= to).length, files)
  }
  assert.equal(jar.parts.reduce((n, p) => n + p.files, 0), jar.files.length)
})

test('runs and pairs say the same', () => {
  const pairs = [[1, 9], [2, 9], [3, 9], [7, 20], [8, 21], [9, 22], [10, 5]]
  const back = runs(pairs).flatMap(([first, count, target, step]) => Array.from({ length: count }, (_, i) => [first + i, target + i * step]))
  assert.deepEqual(back, pairs)
  assert.throws(() => resolve([[['stone', {}], ['dirt', {}]], [['stone', {}], ['gravel', {}]]]), /two states/)
  assert.throws(() => resolve([[['leaf_litter', { facing: 'up' }], ['dirt', {}]]]), /no facing=up/)
})
