#!/usr/bin/env node
// Places and uses every block with old clients. See "Placing and using every block" in docs/dev/TESTING.md.
import fs from 'node:fs'
import path from 'node:path'
import { CLIENTS } from '../../../tools/blocks/table.mjs'
import { cli, run } from '../lib/cli.js'
import { cacheRoot, repoRoot } from '../lib/paths.js'
import { taskFrom } from '../lib/ports.js'
import { gameVersionOf, toProtocol } from '../lib/versions.js'
import { HELD, blocks, nothingToHit, placing } from '../lib/block-use/plan.js'
import { compareUse, differing, met, metAhead, sorted } from '../lib/block-use/compare.js'
import { readFacts, runBlockUse } from '../lib/block-use/run.js'

const USAGE = `usage: node bin/block-use.js --task <name> --facts <folder>[,<folder>] --reference <file> --clients <a,b,...> [options]

Players of each version place every block and click every block, on a survival server with Refract.
What becomes of the blocks is compared with what the same clicks do for a 26.4.1 player. A case that
differs is played once more, and told only if it differs again.

  --facts <folders>    the outlines of each version's blocks (tools/blocks/README.md)
  --reference <file>   what 26.4.1 does. With --clients 26.4.1 the file is written instead: run it
                       twice, and what differs between the two is left out from then on
  --what <a,b,...>     place, water (place into water), hand, tools. Default all
  --only <regex>       only items and blocks that match
  --players <n>        how many play at once, default 8
  --latency <ms>       play through a relay with this round trip
  --trace              write every packet of every player to the log folder. Use it with --only
  --plugin <path>      default build/plugin/refract.calcite
  --calcite <exe>      default as in the survival suite
  --log-dir <dir>      default tests/harness/.cache/block-use/<time>`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' }, slot: { type: 'string' }, facts: { type: 'string' }, reference: { type: 'string' }, clients: { type: 'string' },
    what: { type: 'string', default: 'place,water,hand,tools' }, only: { type: 'string', default: '' }, players: { type: 'string', default: '8' },
    latency: { type: 'string', default: '0' }, trace: { type: 'boolean', default: false }, plugin: { type: 'string' }, calcite: { type: 'string' }, 'log-dir': { type: 'string' }
  })
  if (!values.facts || !values.reference || !values.clients) throw new Error(USAGE)
  const log = m => process.stderr.write(`[block-use] ${m}\n`)
  const logDir = values['log-dir'] || path.join(cacheRoot(), 'block-use', String(Date.now()))
  const plugin = values.plugin || path.join(repoRoot(), 'build', 'plugin', 'refract.calcite')
  const what = values.what.split(',')
  const only = new RegExp(values.only)
  const known = fs.existsSync(values.reference) ? JSON.parse(fs.readFileSync(values.reference, 'utf8')) : {}
  const folders = values.facts.split(',')
  let ok = true
  for (const protocol of values.clients.split(',').map(toProtocol)) {
    const own = protocol === 779
    const [, version] = own ? [779, '26.4.1'] : CLIENTS.findLast(([p]) => p <= protocol)
    const file = folders.map(f => path.join(f, `${version}.json`)).find(f => fs.existsSync(f))
    if (!file) throw new Error(`no facts for ${version}`)
    const rounds = []
    for (const kind of ['place', 'water']) {
      if (what.includes(kind)) rounds.push(...placing().filter(c => only.test(c.item)).map(c => ({ kind: 'place', ...c, water: kind === 'water' })))
    }
    const every = blocks().filter(b => only.test(b.block) && !nothingToHit(protocol, b.block))
    for (const held of HELD) {
      if (!what.includes(held ? 'tools' : 'hand')) continue
      // With something in the hand only what does something for 26.4.1 is worth the time.
      const wanted = held ? every.filter(b => (known[`use ${b.block}${b.state}|${held}`] ?? { acts: own }).acts) : every
      for (let n = 0; n < wanted.length; n += 4) rounds.push({ kind: 'use', held, blocks: wanted.slice(n, n + 4) })
    }
    log(`${gameVersionOf(protocol)}: ${rounds.length} rounds`)
    const report = await runBlockUse({
      protocol, rounds, players: Number(values.players), plugin, calcite: values.calcite, task: taskFrom(values), logDir: path.join(logDir, String(protocol)),
      facts: readFacts(file), latency: Number(values.latency), traced: values.trace, again: own ? undefined : results => differing(rounds, known, results), log: m => log(`  ${m}`)
    })
    fs.writeFileSync(path.join(logDir, `${protocol}.json`), JSON.stringify(report))
    for (const p of [...report.problems, ...report.refusedCommands, ...report.faults, ...report.parseErrors.map(e => JSON.stringify(e)), ...report.handlerErrors.map(e => JSON.stringify(e))].slice(0, 20)) log(`  ${p.slice(0, 300)}`)
    if (own) {
      for (const [key, r] of Object.entries(report.results)) {
        const before = known[key]
        const same = !before?.changes || JSON.stringify([sorted(before.changes), before.left, before.spent, before.window, before.heard]) === JSON.stringify([sorted(r.changes), r.left, r.click?.spent, r.click?.window, r.click?.heard])
        known[key] = {
          changes: sorted(r.changes), again: r.clicks && met(r.clicks.again), met: r.click && metAhead(r), left: r.left, spent: r.click?.spent, window: r.click?.window, heard: r.click?.heard, start: r.start,
          acts: !!(r.changes && Object.keys(r.changes).length) || r.click?.window || before?.acts || undefined, varies: !same || before?.varies || undefined
        }
      }
      fs.writeFileSync(values.reference, JSON.stringify(known))
      log(`${Object.keys(report.results).length} cases written, ${Object.values(known).filter(k => k.varies).length} vary`)
      continue
    }
    const { rows, counts, elsewhere } = compareUse(known, report.results)
    fs.writeFileSync(path.join(logDir, `${protocol}-differences.json`), JSON.stringify(rows, null, 1))
    const once = report.first ? compareUse(known, report.first.results).rows.filter(r => !rows.some(again => again.key === r.key)) : []
    fs.writeFileSync(path.join(logDir, `${protocol}-once.json`), JSON.stringify(once, null, 1))
    if (once.length) log(`  ${once.length} differed the first time and not the second`)
    log(`${gameVersionOf(protocol)}: ${Object.keys(report.results).length} cases, ${Object.entries(counts).map(([k, n]) => `${k}: ${n}`).join(', ') || 'all as on 26.4.1'}`)
    if (elsewhere) log(`  ${elsewhere} clicks met another block or another side of it, which has another form there`)
    if (rows.length || report.problems.length || report.faults.length) ok = false
  }
  log(`in ${logDir}`)
  return ok ? 0 : 1
})
