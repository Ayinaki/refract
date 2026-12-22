#!/usr/bin/env node
// Sends every value of every field through every step and compares what it means on both sides.
// See "The meaning of every field" in docs/dev/TESTING.md.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { cli, run } from '../lib/cli.js'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'
import { sweep } from '../lib/semantic-sweep.js'

const USAGE = `usage: node bin/semantics.js [options] [<lower protocol of a step> ...]

Runs each step on its own and prints what changed its meaning on the way.

  --xlate <exe>        default build/xlate[.exe]
  --packet <regex>     only these packets
  --state <state>      only login, configuration or play
  --bound c|s          only clientbound or serverbound
  --samples <n>        IDs tried in each registry (default 40)
  --jobs <n>           steps at a time (default 4)
  --json <file>        write everything that was found there instead of printing it
  --all                also print stand-ins for what the other side lacks`

const DIRECTIONS = { c: 'toClient', s: 'toServer' }

async function step (lo, values) {
  const hi = PROTOCOLS[PROTOCOLS.indexOf(lo) + 1]
  const [low, high] = [loadVersion(lo), loadVersion(hi)]
  const report = []
  for (const state of ['login', 'configuration', 'play']) {
    if (values.state && values.state !== state) continue
    if (!high.protocolJson[state] || !low.protocolJson[state]) continue
    for (const bound of ['c', 's']) {
      if (values.bound && values.bound !== bound) continue
      const direction = DIRECTIONS[bound]
      const [from, to] = bound === 'c' ? [high, low] : [low, high]
      const rows = await sweep(values.xlate, from, to, state, direction, {
        only: values.packet && new RegExp(`^(${values.packet})$`),
        samples: Number(values.samples)
      })
      const where = { step: `${lo}_${hi}`, state, bound }
      report.push({ ...where, never: rows.never })
      for (const r of rows) {
        report.push({
          ...where,
          packet: r.packet,
          exists: r.exists,
          cases: r.cases,
          dropped: r.dropped,
          unhandled: r.unhandled,
          answers: r.answers,
          sent: Object.fromEntries(r.sent),
          unmade: [...r.unmade].slice(0, 5),
          failed: [...r.failed.values()].slice(0, 8),
          dropsAt: r.dropsAt && r.dropped < r.cases ? Object.fromEntries([...r.dropsAt].map(([k, v]) => [k, v.map(String)])) : undefined,
          lost: r.lost,
          madeUp: r.madeUp,
          fields: Object.fromEntries([...r.fields].map(([k, f]) => [k, { meaning: f.meaning, same: f.same, gone: f.gone, changed: [...f.changed.keys()] }]))
        })
      }
    }
  }
  return report
}

function print (r, all) {
  if (r.never) {
    if (r.never.length) console.log(`${r.step} ${r.state[0]}${r.bound}: NEVER SENT ${r.never.join(' ')}`)
    return
  }
  const where = `${r.step} ${r.state[0]}${r.bound} ${r.packet}`
  for (const f of r.failed) console.log(`${where}: FAILED ${f.slice(0, 220)}`)
  if (r.unmade.length && !r.cases) console.log(`${where}: UNMADE ${r.unmade[0].join(' ')}`)
  if (r.dropped === r.cases && r.cases) console.log(`${where}: ${r.exists ? 'DROPPED' : 'dropped'}`)
  if (r.dropsAt) console.log(`${where}: DROPS SOME ${JSON.stringify(r.dropsAt).slice(0, 220)}`)
  for (const [path, f] of Object.entries(r.fields)) {
    for (const c of f.changed.slice(0, all ? 500 : 6)) if (all || !c.startsWith('standin')) console.log(`${where} ${path} [${f.meaning ?? '?'}] ${c}`)
  }
  if (r.lost?.length) console.log(`${where}: LOST ${r.lost.join(' ')}`)
  if (r.madeUp?.length) console.log(`${where}: MADE UP ${r.madeUp.join(' ')}`)
}

// One process per step: reading packets back is most of the work, and it is all in JavaScript.
async function several (steps, args, jobs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-semantics-'))
  const queue = [...steps]
  const reports = new Map()
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let lo; (lo = queue.shift());) {
      const file = path.join(dir, `${lo}.json`)
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args, '--json', file, String(lo)], { stdio: ['ignore', 'ignore', 'inherit'] })
        child.on('error', reject)
        child.on('close', code => code ? reject(new Error(`step ${lo} ended with ${code}`)) : resolve())
      })
      reports.set(lo, JSON.parse(fs.readFileSync(file)))
    }
  })).finally(() => fs.rmSync(dir, { recursive: true, force: true }))
  return steps.flatMap(lo => reports.get(lo))
}

run(async () => {
  const { values, positionals } = cli(USAGE, {
    xlate: { type: 'string', default: path.join('build', process.platform === 'win32' ? 'xlate.exe' : 'xlate') },
    packet: { type: 'string' },
    state: { type: 'string' },
    bound: { type: 'string' },
    samples: { type: 'string', default: '40' },
    jobs: { type: 'string', default: '4' },
    json: { type: 'string' },
    all: { type: 'boolean' }
  }, { allowPositionals: true })
  const steps = positionals.length ? positionals.map(toProtocol) : PROTOCOLS.slice(0, -1)
  const pass = ['xlate', 'packet', 'state', 'bound', 'samples'].flatMap(k => values[k] ? ['--' + k, values[k]] : [])
  const report = steps.length === 1 ? await step(steps[0], values) : await several(steps, pass, Number(values.jobs))
  if (values.json) fs.writeFileSync(values.json, JSON.stringify(report))
  else for (const r of report) print(r, values.all)
  return 0
})
