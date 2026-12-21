#!/usr/bin/env node
// One line a version from the reports of a real-client run: node bin/real-client-table.js <dir>
// where <dir> holds the downloaded client-<version> artifacts. Needs no packages.
import fs from 'node:fs'
import path from 'node:path'
import { outcome, table } from '../lib/real-client/table.js'

const [dir] = process.argv.slice(2)
if (!dir) {
  process.stderr.write('usage: node bin/real-client-table.js <dir>\n')
  process.exit(2)
}
const read = (file) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
const rows = []
for (const name of fs.readdirSync(dir).filter(n => n.startsWith('client-'))) {
  const version = name.slice('client-'.length)
  // Zipped from one folder up, or from the version's own, by what the artifact held.
  const at = [path.join(dir, name, version), path.join(dir, name)].find(d => fs.existsSync(path.join(d, 'summary.md')) || fs.existsSync(path.join(d, 'refract'))) ?? path.join(dir, name)
  rows.push({ version, ...outcome(read(path.join(at, 'refract', 'report.json')), read(path.join(at, 'control', 'report.json'))) })
}
process.stdout.write(table(rows))
