import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { reach, releases, uses } from './reached.mjs'

const sources = {
  'engine/pipeline.calx': 'import steps.all.{step_between}\nimport steps.s755_756.words.{one}\n',
  'engine/wire.calx': '',
  'engine/steps/all.calx': 'import steps.s047_107.entry as s047_107\nimport steps.s755_756.entry as s755_756\n',
  'engine/steps/s047_107/entry.calx': 'import steps.s340_393.items\nimport wire.{Reader}\n',
  'engine/steps/s340_393/items.calx': 'import wire.{\n    Reader,\n}\n',
  'engine/steps/s755_756/entry.calx': 'import std.json.{Json}\n',
  'engine/steps/s755_756/words.calx': '',
  'engine/steps/s765_766/entry.calx': 'import steps.s340_393.items.{egg}\n',
  'engine/steps/s765_766/entry_test.calx': 'import steps.s755_756.entry\n',
  'plugin/translate.calx': 'import refract.pipeline.{run}\nimport profile.{Profile}\n',
  'plugin/profile.calx': ''
}

test('a step reaches its own version and all older ones', () => {
  assert.equal(reach(['engine/steps/s047_107/entry.calx'], sources), 47)
  assert.equal(reach(['engine/steps/s755_756/entry.calx'], sources), 755)
  assert.equal(reach(['engine/steps/s047_107/entry.calx', 'engine/steps/s755_756/entry.calx', 'docs/x.md'], sources), 755)
})

test('a step whose code a newer one uses reaches that one too', () => {
  assert.equal(reach(['engine/steps/s340_393/items.calx'], sources), 765)
})

test('what the plugin itself uses reaches every version, and so does what cannot be judged', () => {
  for (const file of ['engine/wire.calx', 'engine/steps/s755_756/words.calx', 'engine/pipeline.calx', 'plugin/profile.calx', 'plugin/get-sdk.sh', 'engine/gen/looks.bin', 'engine/steps/all.calx', 'engine/gone.calx']) {
    assert.equal(reach([file], sources), Infinity, file)
  }
})

test('tests and docs reach no version', () => {
  assert.equal(reach(['docs/a.md', 'plugin/README.md', 'engine/steps/s765_766/entry_test.calx', 'tests/harness/lib/bot.js', '.github/workflows/ci.yml'], sources), 0)
})

test('an import it cannot follow is an error and not a guess', () => {
  assert.throws(() => uses({ ...sources, 'engine/new.calx': 'import steps.s999_1000.entry\n' }), /which is no file/)
})

test('it reads the plugin as it is', () => {
  const root = path.join(import.meta.dirname, '..', '..')
  const all = releases(fs.readFileSync(path.join(root, 'tests/harness/lib/versions.js'), 'utf8'))
  assert.deepEqual([all[0], all.length >= 52], [[47, '1.8.9'], true])
  const run = (file) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'reached.mjs')], { input: `${file}\n`, encoding: 'utf8' }).stdout.trim()
  assert.equal(run('engine/refract.calx'), 'all')
  assert.equal(run('docs/dev/CI.md'), 'none')
  assert.match(run('engine/steps/s107_108/entry.calx'), /^1\.8\.9,1\.9\b/)
})
