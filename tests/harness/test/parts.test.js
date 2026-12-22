import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { joined, partOf } from '../lib/parts.js'
import { PROTOCOLS } from '../lib/versions.js'

test('the parts of a sweep hold every version once', () => {
  for (const parts of [1, 2, 3, 7]) {
    const all = Array.from({ length: parts }, (_, i) => partOf(PROTOCOLS, `${i + 1}/${parts}`))
    assert.deepEqual(joined(all.flat().map(protocol => ({ protocol })), PROTOCOLS).map(r => r.protocol), PROTOCOLS)
    assert.ok(Math.max(...all.map(p => p.length)) - Math.min(...all.map(p => p.length)) <= 1)
  }
  for (const wrong of ['0/3', '4/3', '3', 'a/b', '1/0']) assert.throws(() => partOf(PROTOCOLS, wrong), /a part is/)
})

test('ci runs every part of what it shares between machines', () => {
  const workflow = fs.readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const shared = new Map()
  let job
  for (const line of workflow.split(/\r?\n/)) {
    job = /^  (\w[\w-]*):$/.exec(line)?.[1] ?? job
    const [, os = '', part, parts] = /^ +- \{(?: os: ([\w-]+),)?.* part: (\d+)\/(\d+) \}$/.exec(line) ?? []
    if (part) shared.set(`${job} ${os}`, [...shared.get(`${job} ${os}`) ?? [], `${part}/${parts}`])
  }
  assert.deepEqual([...shared.keys()], ['test ubuntu-latest', 'test windows-latest', 'items '])
  for (const [where, found] of shared) {
    const parts = Number(found[0].split('/')[1])
    assert.deepEqual(found, Array.from({ length: parts }, (_, i) => `${i + 1}/${parts}`), where)
  }
})

test('a part that is missing, there twice or unknown is an error', () => {
  const of = (...protocols) => protocols.map(protocol => ({ protocol }))
  assert.throws(() => joined(of(47), [47, 107]), /missing 107/)
  assert.throws(() => joined(of(47, 107, 107), [47, 107]), /twice or unknown 107/)
  assert.throws(() => joined(of(47, 5), [47]), /unknown 5/)
  assert.throws(() => joined([], [47]), /missing 47/)
})
