import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { isNodeTest, reach, readSources, SWEEPS as KNOWN } from '../../tests/harness/lib/reach.js'
import { dealt, inWords, NODE_TESTS, plan, SWEEPS, understood } from './ci-plan.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const sources = readSources(root)
const nothing = { all: false, why: [], calx: [], fmt: [], tests: [], sweeps: [], itemTable: false, plugin: false, harness: false, node: [], docs: false, packs: false }
const jobs = ['check', 'test', 'plugin', 'sweeps', 'items', 'harness']

// What the program itself prints, given the text of reach.js or no file at all.
function printed(text) {
  const folder = mkdtempSync(join(tmpdir(), 'ci-plan-'))
  try {
    const args = [fileURLToPath(new URL('ci-plan.mjs', import.meta.url))]
    if (text !== undefined) writeFileSync(args[1] = join(folder, 'reach.json'), text)
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } })
    assert.equal(status, 0, stderr)
    return { stderr, ...Object.fromEntries(stdout.trimEnd().split('\n').map(line => [line.slice(0, line.indexOf('=')), JSON.parse(line.slice(line.indexOf('=') + 1))])) }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

test('without an answer, or with one it can\'t use, everything runs', () => {
  const { stderr, ...whole } = printed()
  assert.deepEqual([whole.calx, whole.fmt, whole.tests, whole.node, whole.docs, whole.packs], [['all'], ['all'], ['all'], NODE_TESTS, true, true])
  assert.deepEqual(jobs.map(job => whole[job].length), [2, 5, 2, 3, 3, 2])
  const wrong = [
    '', 'reach.js failed', '{}', 'null',
    ...[{ sweeps: ['new'] }, { calx: undefined }, { calx: ['a b'] }, { calx: ['../a'] }, { calx: ['-x'] }, { calx: ['$(x)'] }, { tests: ['engine/a.calx'] }, { node: ['a.js'] }, { harness: true }, { docs: 'no' }]
      .map(part => JSON.stringify({ ...nothing, ...part }))
  ]
  for (const text of wrong) {
    const { stderr, ...jobs } = printed(text)
    assert.deepEqual(jobs, whole, text)
    assert.match(stderr, /^::warning::What the change reaches is not known/, text)
  }
  // The same when reach.js itself says so.
  assert.deepEqual(plan(understood(reach(['.github/workflows/ci.yml'], sources))), whole)
})

test('a change that reaches nothing starts no job', () => {
  const none = plan(understood(nothing))
  assert.deepEqual(jobs.map(job => none[job]), jobs.map(() => []))
  assert.match(inWords(none, nothing)[0], /nothing, as the change reaches no check/)
})

test('a change in one step runs what uses the step', () => {
  const reached = understood(reach(['engine/steps/s107_108/entry.calx'], sources))
  const some = plan(reached)
  assert.deepEqual(some.fmt, ['engine/steps/s107_108/entry.calx'])
  assert.ok(some.tests.length > 8 && some.tests.length < 100)
  assert.deepEqual(some.test.map(m => m.part), ['1/2', '2/2', '1/3', '2/3', '3/3'])
  assert.deepEqual(some.sweeps.flatMap(m => m.names.split(', ')).sort(), [...reached.sweeps].sort())
  assert.match(inWords(some, reached).join('\n'), /\*\*Not reached, so not run:\*\* .*the sweep refract_datagen/)
})

test('a few files of tests need one machine of each system', () => {
  const few = plan({ ...nothing, calx: ['engine/a.calx'], tests: ['engine/a.calx'] })
  assert.deepEqual(few.test, [{ os: 'ubuntu-latest', part: '1/1', builds: '1/2' }, { os: 'windows-latest', part: '1/1', builds: '1/3' }])
})

test('each sweep is dealt to one machine, four at most', () => {
  for (let n = 0; n <= Object.keys(SWEEPS).length; n++) {
    const names = Object.keys(SWEEPS).slice(0, n)
    const machines = dealt(names)
    assert.deepEqual(machines.flatMap(m => m.names ? m.names.split(', ') : []).sort(), [...names].sort())
    assert.deepEqual(machines.map(m => m.commands.split('\n').length <= 4 && m.commands.split('\n').length === m.names.split(', ').length), machines.map(() => true))
    assert.equal(machines.length, Math.ceil(n / 4))
  }
  assert.deepEqual(Object.keys(SWEEPS).sort(), [...KNOWN, 'refract_datagen'].sort())
})

test('the patterns find each file of Node tests that reach.js knows', () => {
  assert.deepEqual(globSync(NODE_TESTS, { cwd: root }).map(f => f.replaceAll('\\', '/')).sort(), Object.keys(sources).filter(isNodeTest).sort())
})

test('ci passes on every output and uses it', () => {
  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  for (const name of Object.keys(plan(nothing))) {
    assert.ok(workflow.includes(`      ${name}: \${{ steps.plan.outputs.${name} }}`), `the job reach doesn't pass on ${name}`)
    assert.ok(workflow.includes(`needs.reach.outputs.${name}`), `no job uses ${name}`)
  }
  for (const job of jobs) assert.match(workflow, new RegExp(`\\n  ${job}:\\n    name: .*\\n    needs: reach\\n    if: needs\\.reach\\.outputs\\.${job} != '\\[\\]'\\n`))
})
