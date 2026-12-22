// node tools/texts/ask.mjs <jars> <libraries> [file of hex lines] : see README.md
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CASES, bytes, oldForm } from '../../tests/harness/lib/text-cases.js'

const VERSIONS = { 765: '1.20.4', 766: '1.20.6', 767: '1.21.1', 768: '1.21.3', 769: '1.21.4', 770: '1.21.5', 772: '1.21.8', 773: '1.21.10', 774: '1.21.11', 775: '26.1.2', 776: '26.2', 777: '26.3', 779: '26.4.1' }
const here = path.dirname(fileURLToPath(import.meta.url))
const [jars, libraries, ...rest] = process.argv.slice(2)
if (!libraries) { console.error('usage: node tools/texts/ask.mjs <folder of <version>.jar, .json and .txt> <folder of libraries> [<protocol> <file of hex lines>]'); process.exit(2) }
const have = new Set(fs.readdirSync(libraries))

/** What the game of `version` says of each of `lines`. */
export function ask (version, lines) {
  const names = JSON.parse(fs.readFileSync(path.join(jars, `${version}.json`))).libraries.map(l => l.downloads?.artifact?.path?.split('/').at(-1)).filter(n => n && have.has(n))
  const mappings = path.join(jars, `${version}.txt`)
  const classPath = [path.join(jars, `${version}.jar`), ...new Set(names.map(n => path.join(libraries, n)))].join(path.delimiter)
  return new Promise((resolve, reject) => {
    // Its log files go to the folder it starts in.
    const child = spawn('java', ['-Xmx1g', '-cp', classPath, path.join(here, 'java', 'ReadTexts.java'), fs.existsSync(mappings) ? mappings : '-'], { cwd: fs.mkdtempSync(path.join(os.tmpdir(), 'texts-')) })
    let out = '', err = ''
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { err += d })
    child.on('error', reject)
    child.on('close', () => {
      const answers = out.split('\n').map(l => l.trim()).filter(l => l && !/^\[\d\d:/.test(l)).slice(-lines.length)
      if (answers.length === lines.length) resolve(answers)
      else reject(new Error(`${version} answered ${answers.length} of ${lines.length}: ${err.slice(-1500)}`))
    })
    child.stdin.end(lines.join('\n') + '\n')
  })
}

if (rest.length) {
  const lines = fs.readFileSync(rest[1], 'utf8').split('\n').filter(Boolean)
  const answers = await ask(VERSIONS[rest[0]], lines)
  answers.forEach((a, i) => console.log(a === 'ok' ? a : `${a}\n  ${lines[i]}`))
  process.exitCode = answers.every(a => a === 'ok') ? 0 : 1
} else {
  const refused = {}
  for (const [protocol, version] of Object.entries(VERSIONS)) {
    const answers = await ask(version, CASES.map(([, text]) => bytes(protocol < 770 ? oldForm(text) : text).toString('hex')))
    refused[protocol] = CASES.flatMap(([name], i) => answers[i] === 'ok' ? [] : [name])
    if (process.env.SAY) CASES.forEach(([name], i) => { if (answers[i] !== 'ok') console.log(version, name, '|', answers[i].slice(0, 300)) })
    console.log(version, 'reads', CASES.length - refused[protocol].length, 'of', CASES.length)
  }
  // By text: the protocols that refuse it.
  const table = Object.fromEntries(CASES.map(([name]) => [name, Object.keys(refused).filter(p => refused[p].includes(name)).map(Number)]).filter(([, p]) => p.length))
  fs.writeFileSync(path.join(here, 'refused.json'), '{\n' + Object.entries(table).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n')
}
