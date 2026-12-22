import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// What calx-ci.sh makes of the answers a stand-in for calx gives, one for each time the file is started.
function play(...answers) {
  const root = mkdtempSync(join(tmpdir(), 'calx-ci-'))
  const write = (name, text) => { writeFileSync(join(root, name), text); chmodSync(join(root, name), 0o755) }
  try {
    for (const folder of ['bin', 'engine', 'plugin']) mkdirSync(join(root, folder))
    copyFileSync(fileURLToPath(new URL('calx-ci.sh', import.meta.url)), join(root, 'calx-ci.sh'))
    write('plugin/get-sdk.sh', 'exit 0\n')
    write('engine/a.calx', '@test\nfn a() {\n}\n')
    write('there', '')
    answers.forEach((said, i) => write(`answer${i + 1}`, `${said}\n`))
    write('bin/calx', `#!/usr/bin/env bash
[ "$1" = test ] || exit 0
echo >> started
answer="answer$(grep -c '' started)"
cat "$answer"
! grep -q '^FAIL' "$answer"
`)
    const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root }).status, 0)
    git('init', '-q')
    git('add', 'engine', 'plugin')
    const env = { ...process.env, PATH: join(root, 'bin') + delimiter + process.env.PATH, GITHUB_STEP_SUMMARY: '' }
    const { status, stdout } = spawnSync('bash', ['calx-ci.sh', 'test'], { cwd: root, env, encoding: 'utf8' })
    return { green: status === 0, said: stdout, starts: readFileSync(join(root, 'started'), 'utf8').length }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const running = program => `running ${program}`
const lost = `${running('gone')}\nFAIL  a: it couldn't start\nFAIL  b: it couldn't start\n0 passed, 2 failed`
const passed = `${running('there')}\nok    a\nok    b\n2 passed, 0 failed`

test('a file whose program was gone before any of its tests started is started once more, and the log says so', () => {
  const { green, said, starts } = play(lost, passed)
  assert.deepEqual([green, starts], [true, 2], said)
  assert.match(said, /::warning file=engine\/a\.calx::None of the tests .* started once more/)
  assert.match(said, /2 tests passed, 0 failed, in 1 files .* 1 started twice/)
})

test('the second time counts, whatever it says', () => {
  for (const second of [lost, `${running('there')}\nFAIL  a: 1 is not 2\nok    b\n1 passed, 1 failed`]) {
    const { green, said, starts } = play(lost, second, passed)
    assert.deepEqual([green, starts], [false, 2], said)
  }
})

test('a file is never started again when one of its tests had started or its program is still there', () => {
  for (const first of [
    `${running('there')}\nFAIL  a: 1 is not 2\nok    b\n1 passed, 1 failed`,
    `${running('gone')}\nFAIL  a: 1 is not 2\nFAIL  b: it couldn't start\n0 passed, 2 failed`,
    `${running('gone')}\nok    a\nFAIL  b: it couldn't start\n1 passed, 1 failed`,
    lost.replace('gone', 'there'),
    lost.replace(running('gone'), ''),
    'FAIL  engine/a.calx does not compile',
  ]) {
    const { green, said, starts } = play(first, passed)
    assert.deepEqual([green, starts], [false, 1], said)
  }
})

test('a file that passes is started once', () => {
  const { green, said, starts } = play(passed)
  assert.deepEqual([green, starts], [true, 1], said)
  assert.doesNotMatch(said, /::warning/)
})
