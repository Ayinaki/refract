// Runs a program of `java/` inside a version's own jar, with one question a line and one answer for each. See README.md.
import { Readable } from 'node:stream'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** The newest game of each protocol whose code Mojang gives names for. */
export const VERSIONS = {
  498: '1.14.4', 578: '1.15.2', 754: '1.16.5', 756: '1.17.1', 758: '1.18.2', 760: '1.19.2', 761: '1.19.3', 762: '1.19.4', 763: '1.20.1', 764: '1.20.2',
  765: '1.20.4', 766: '1.20.6', 767: '1.21.1', 768: '1.21.3', 769: '1.21.4', 770: '1.21.5', 771: '1.21.6', 772: '1.21.8', 773: '1.21.10', 774: '1.21.11',
  775: '26.1.2', 776: '26.2', 777: '26.3', 778: '26.4', 779: '26.4.1'
}
const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * The games in `jars`, a folder with `<version>.jar`, its `<version>.json` from Mojang's version manifest and, before 26.1, its
 * `<version>.txt` of mappings, with their libraries side by side in `libraries`.
 */
export function games (jars, libraries) {
  const have = new Set(fs.readdirSync(libraries))
  return {
    has: version => fs.existsSync(path.join(jars, `${version}.jar`)),
    /** What `program` says of each of `lines` in the game of `version`. `more` is what else the program is told. */
    ask (version, program, lines, ...more) {
      const names = JSON.parse(fs.readFileSync(path.join(jars, `${version}.json`))).libraries.map(l => l.downloads?.artifact?.path?.split('/').at(-1)).filter(n => n && have.has(n))
      const mappings = path.join(jars, `${version}.txt`)
      const classPath = [path.join(jars, `${version}.jar`), ...new Set(names.map(n => path.join(libraries, n)))].join(path.delimiter)
      return new Promise((resolve, reject) => {
        // Its log files go to the folder it starts in.
        const child = spawn('java', ['-Xmx1g', '-cp', classPath, path.join(here, 'java', program), fs.existsSync(mappings) ? mappings : '-', ...more], { cwd: fs.mkdtempSync(path.join(os.tmpdir(), 'texts-')) })
        let out = '', err = ''
        child.stdout.on('data', d => { out += d })
        child.stderr.on('data', d => { err += d })
        child.on('error', reject)
        child.stdin.on('error', () => {})
        child.on('close', () => {
          const answers = out.split('\n').filter(l => l.startsWith('ANSWER ')).map(l => l.slice(7).trim())
          if (process.env.LOG) fs.appendFileSync(process.env.LOG, `\n== ${version}\n${out}${err}`)
          if (answers.length === lines.length) resolve(answers)
          else reject(new Error(`${version} answered ${answers.length} of ${lines.length}: ${err.slice(-1500)}`))
        })
        // In parts: all of it can be more than one string holds.
        Readable.from((function * () { for (let i = 0; i < lines.length; i += 1000) yield lines.slice(i, i + 1000).join('\n') + '\n' })()).pipe(child.stdin)
      })
    }
  }
}
