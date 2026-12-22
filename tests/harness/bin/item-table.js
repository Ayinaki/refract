// Every item of the newest version on every client, there and back: docs/dev/TESTING.md, "Every item".
import os from 'node:os'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import { PROTOCOLS, toProtocol } from '../lib/versions.js'
import { itemReport } from '../lib/item-report.js'
import { reasonFor } from '../lib/item-reasons.js'
import { stacks, sweep } from '../lib/item-sweep.js'

const DOCUMENT = new URL('../../../docs/ITEMS.md', import.meta.url)

if (process.send) {
  process.on('message', ({ xlate, protocol, variants }) => {
    try {
      const { rows, ...more } = sweep(xlate, protocol, stacks(variants))
      process.send({ ...more, rows: [...rows] })
    } catch (error) {
      process.send({ protocol, error: error.stack })
    }
  })
} else {
  const args = process.argv.slice(2)
  const option = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] }
  const [variants, jobs, out] = [option('--variants')?.split(','), Number(option('--jobs') ?? (process.env.CI ? Math.min(4, os.availableParallelism()) : 2)), option('--out')]
  const flag = name => { const i = args.indexOf(name); return i >= 0 && Boolean(args.splice(i, 1)) }
  const [write, check] = [flag('--write'), flag('--check')]
  const [xlate, ...clients] = args
  if (!xlate) throw new Error('usage: item-table.js path/to/xlate [clients ...] [--variants plain,worn] [--jobs 2] [--out report.json] [--write | --check]')
  if ((write || check) && (clients.length || variants)) throw new Error('the document has every client and every kind of stack')
  const waiting = (clients.length ? clients.map(toProtocol) : PROTOCOLS.filter(p => p !== 779))
  const reports = []
  await Promise.all(Array.from({ length: Math.min(jobs, waiting.length) }, () => new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url))
    const next = () => waiting.length ? child.send({ xlate, protocol: waiting.shift(), variants }) : (child.disconnect(), resolve())
    child.on('message', report => { reports.push(report); next() })
    child.on('exit', code => { if (code) reject(new Error('a worker stopped: ' + code)) })
    next()
  })))
  reports.sort((a, b) => a.protocol - b.protocol)
  if (out) fs.writeFileSync(out, JSON.stringify(reports))
  for (const { protocol, error, sent, rows, faults } of reports) {
    if (error) {
      console.error(protocol, error)
      process.exitCode = 1
      continue
    }
    const counts = {}
    for (const f of faults) counts[f.class] = (counts[f.class] ?? 0) + 1
    console.log(protocol, `${sent} stacks, ${rows.filter(([, r]) => !r.native).length} stand-ins`, JSON.stringify(counts))
  }
  if ((write || check) && !process.exitCode) {
    const now = itemReport(reports, stacks(), reasonFor)
    if (write) fs.writeFileSync(DOCUMENT, now)
    else if (fs.readFileSync(DOCUMENT, 'utf8').replaceAll('\r\n', '\n') !== now) {
      const old = new Set(fs.readFileSync(DOCUMENT, 'utf8').split(/\r?\n/))
      console.error('docs/ITEMS.md is out of date. Look at what changed, and run this with --write if it is right:')
      for (const line of now.split('\n').filter(l => !old.has(l)).slice(0, 40)) console.error('+ ' + line)
      process.exitCode = 1
    }
  }
}
