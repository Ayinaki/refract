#!/usr/bin/env node
// Writes docs/ENTITIES.md: every entity type of the newest version on every older client, measured.
//
//   entities.js path/to/xlate            writes the page
//   entities.js path/to/xlate --check    fails if the page is out of date, or if a client would be sent
//                                        data its entity has no place for
//   ... --json <file>                    also writes the whole table
import fs from 'node:fs'
import { entityTable, refusals } from '../lib/entity-table.js'
import { KNOWN } from '../lib/entity-looks.js'
import { counts, page, PAGE } from '../lib/entity-page.js'

const args = process.argv.slice(2)
const [xlate] = args
if (!xlate || xlate.startsWith('--')) throw new Error('usage: entities.js path/to/xlate [--check] [--json file]')
const table = await entityTable(xlate)
if (args.includes('--json')) fs.writeFileSync(args[args.indexOf('--json') + 1], JSON.stringify([...table], null, 1))

const errors = []
const used = new Set()
for (const [protocol, rows] of table) {
  for (const row of rows) {
    for (const { field, text, known } of refusals(row, protocol)) {
      if (known < 0) errors.push(`${protocol} ${row.type} as ${row.as}, ${field ?? 'its spawn'}: ${text}`)
      else used.add(known)
    }
    // A field the client's own entity has must arrive.
    if (row.itself) for (const l of Object.values(row.lost).flat()) if (l.has) errors.push(`${protocol} ${row.type}: ${l.field} doesn't arrive, though the client has it`)
  }
}
KNOWN.forEach((k, i) => { if (!used.has(i)) errors.push(`${k.about ?? k.type} in KNOWN of lib/entity-looks.js is no longer needed`) })

const text = page(table)
if (!args.includes('--check')) fs.writeFileSync(PAGE, text)
else if (fs.readFileSync(PAGE, 'utf8').replaceAll('\r\n', '\n') !== text) errors.push('docs/ENTITIES.md is out of date: run tests/harness/bin/entities.js without --check')
for (const [protocol, rows] of table) {
  const c = counts(rows)
  console.log(`${protocol}: ${c.itself} itself, ${c.fit} stand-ins of their size, ${c.other} of another, ${c.none} not shown`)
}
for (const e of errors.slice(0, 40)) console.error(e)
if (errors.length) { console.error(`${errors.length} errors`); process.exitCode = 1 }
