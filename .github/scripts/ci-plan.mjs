// Which jobs `ci` starts, from what a change reaches (tests/harness/bin/reach.js). Reads its answer from the file it is
// given, and writes one `name=value` a line for $GITHUB_OUTPUT. Without a file, as on main, everything runs. So it does when
// the answer can't be read or has something in it this doesn't know: docs/dev/CI.md, "Only what a change reaches".
//
//   node .github/scripts/ci-plan.mjs [reach.json] >> "$GITHUB_OUTPUT"
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const BOTH = ['ubuntu-latest', 'windows-latest']
const XLATE = '"$RUNNER_TEMP/xlate"'
/**
 * What the job "Every packet on every version" runs, each with how many seconds it takes beside three others. What they look
 * for is in docs/dev/TESTING.md:
 *   block-states to commands: "Block state and inventory sweeps"
 *   entities: fails when docs/ENTITIES.md no longer says what the engine does, and when a client would get data its
 *     own entity has no place for. "Every entity"
 *   sounds: fails when docs/SOUNDS.md no longer says what the engine does, and when a client would hear another sound
 *     for one it has, or one it doesn't know. "Every sound"
 *   slowest: fails when one packet of a large server takes so much work that a player would lose the connection. It
 *     counts loop turns, which xlate has when it is built with --fuel and which are the same on a busy machine. "The slowest call"
 *   refract_datagen: fails when a table or report of tools/datagen is out of date, and when the data they are made from
 *     is not what the game itself has (data/registries). "Data that isn't a version's own" in docs/dev/MAPPINGS.md
 */
export const SWEEPS = {
  statistics: [44, `node tests/harness/bin/statistics.js ${XLATE}`],
  texts: [43, `node tests/harness/bin/texts.js ${XLATE}`],
  entities: [42, `node tests/harness/bin/entities.js ${XLATE} --check`],
  refract_datagen: [26, 'calx run tools/datagen/refract_datagen.calx -- --minecraft-data tests/harness/node_modules/minecraft-data/minecraft-data --check'],
  'block-states': [25, `node tests/harness/bin/block-states.js ${XLATE}`],
  sounds: [24, `node tests/harness/bin/sounds.js ${XLATE} --check`],
  slowest: [19, `node tests/harness/bin/slowest.js ${XLATE}`],
  items: [19, `node tests/harness/bin/items.js ${XLATE}`],
  commands: [8, `node tests/harness/bin/commands.js ${XLATE}`],
  tags: [7, `node tests/harness/bin/tags.js ${XLATE}`]
}
// A machine has four processors, and each program uses one.
const AT_ONCE = 4

// How many machines share all the tests of Calx. Windows compiles slower, so it gets more. A few files need one.
const PARTS = { 'ubuntu-latest': 2, 'windows-latest': 3 }
const FEW = 40

const EVERYTHING = { all: true, why: [], calx: null, fmt: null, tests: null, sweeps: Object.keys(SWEEPS), itemTable: true, plugin: true, harness: true, node: null }

/** The answer as it is, or why it can't be used. */
export function understood (answer) {
  const files = ['calx', 'fmt', 'tests', 'node']
  for (const field of files.concat('sweeps', 'why')) {
    if (!Array.isArray(answer[field]) || answer[field].some(f => typeof f !== 'string' || !f || /[\r\n]/.test(f))) throw new Error(`${field} is not a list of names`)
  }
  for (const field of ['all', 'itemTable', 'plugin', 'harness']) if (typeof answer[field] !== 'boolean') throw new Error(`${field} is not true or false`)
  for (const field of files) {
    const wrong = answer[field].find(f => !/^[\w./-]+$/.test(f) || f.startsWith('-') || f.split('/').includes('..'))
    if (wrong) throw new Error(`${field} has ${wrong}, which is no path of ours`)
  }
  const unknown = answer.sweeps.find(name => !Object.hasOwn(SWEEPS, name))
  if (unknown) throw new Error(`nobody knows the sweep ${unknown}`)
  if (answer.tests.length && !answer.calx.length) throw new Error('there are tests to run and no files to check')
  if (answer.harness !== answer.node.length > 0) throw new Error('harness and node don\'t agree')
  return answer.all ? { ...EVERYTHING, why: answer.why } : answer
}

/** The sweeps dealt out to as few machines as keep every program on a processor of its own, the longest first. */
export function dealt (names) {
  const machines = Array.from({ length: Math.ceil(names.length / AT_ONCE) }, () => [])
  for (const name of [...names].sort((a, b) => SWEEPS[b][0] - SWEEPS[a][0])) {
    machines.filter(m => m.length < AT_ONCE).sort((a, b) => a.length - b.length)[0].push(name)
  }
  return machines.map((of, i) => ({ number: i + 1, names: of.join(', '), commands: of.map(name => SWEEPS[name][1]).join('\n') }))
}

/** The outputs of the job, by name. A list of files that is empty means all of them. */
export function plan (reached) {
  const some = list => list === null || list.length > 0
  const parts = os => reached.tests && reached.tests.length <= FEW ? 1 : PARTS[os]
  return {
    check: some(reached.calx) || some(reached.fmt) ? BOTH : [],
    calx: reached.calx ?? [],
    fmt: reached.fmt ?? [],
    only_fmt: reached.calx?.length === 0,
    test: some(reached.tests) ? BOTH.flatMap(os => Array.from({ length: parts(os) }, (_, i) => ({ os, part: `${i + 1}/${parts(os)}` }))) : [],
    tests: reached.tests ?? [],
    plugin: reached.plugin ? BOTH : [],
    sweeps: dealt(reached.sweeps),
    items: reached.itemTable ? [1, 2, 3].map(n => ({ number: n, part: `${n}/3` })) : [],
    harness: reached.harness ? BOTH : [],
    node: reached.node ?? []
  }
}

/** What the run says of it on its page. */
export function inWords (jobs, reached) {
  const count = (list, one) => `${list.length} ${one}${list.length === 1 ? '' : 's'}`
  if (reached.all) return ['**Everything runs.**', ...reached.why.slice(0, 20).map(w => `- ${w}`)]
  const lines = [
    [jobs.check.length, `\`calx check\` of ${count(reached.calx, 'file')}, \`calx fmt\` of ${reached.fmt.length}`],
    [jobs.test.length, `\`calx test\` of ${count(reached.tests, 'file')}`],
    [jobs.plugin.length, 'the plugin'],
    [jobs.sweeps.length, `the sweeps ${reached.sweeps.join(', ')}`],
    [jobs.items.length, 'every item'],
    [jobs.harness.length, `${count(reached.node, 'file')} of Node tests`]
  ]
  const said = on => lines.filter(([n]) => Boolean(n) === on).map(([, what]) => what)
  return [`**Runs:** ${said(true).join('; ') || 'nothing, as the change reaches no check'}.`,
    `**Not reached, so not run:** ${['`calx check`', '`calx test`', 'the plugin', 'the sweeps', 'every item', 'the Node tests'].filter((_, i) => !lines[i][0]).join(', ') || 'nothing'}. ` +
    `Of the sweeps: ${Object.keys(SWEEPS).filter(name => !reached.sweeps.includes(name)).join(', ') || 'none left out'}.`,
    '`main` runs everything when this is merged, and so does every night.', ...reached.why.slice(0, 20).map(w => `- ${w}`)]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file] = process.argv.slice(2)
  let reached = { ...EVERYTHING, why: ['This is no pull request.'] }
  if (file) {
    try {
      reached = understood(JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch (e) {
      reached = { ...EVERYTHING, why: [`What the change reaches is not known: ${e.message}`] }
      console.error(`::warning::${reached.why[0].replace(/\s+/g, ' ')}`)
    }
  }
  const jobs = plan(reached)
  for (const [name, value] of Object.entries(jobs)) console.log(`${name}=${JSON.stringify(value)}`)
  const words = inWords(jobs, reached).join('\n') + '\n'
  process.stderr.write(words)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, words)
}
