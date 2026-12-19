#!/usr/bin/env node
// Prints the port range for a task, and whether each port is free. See docs/dev/TESTING.md.

import { cli, run, writeJson } from '../lib/cli.js'
import { portsFor, portProblem, taskFrom } from '../lib/ports.js'

const USAGE = `usage: node bin/ports.js (--task <name> | --slot <n>) [--check]

Prints the slot and ports for a task name or slot number as JSON. With --check, also says
whether each port is free, and exits 1 if one isn't.`

run(async () => {
  const { values } = cli(USAGE, { task: { type: 'string' }, slot: { type: 'string' }, check: { type: 'boolean' } })
  const p = portsFor(taskFrom(values))
  const out = { ...p }
  let busy = 0
  if (values.check) {
    out.problems = {}
    for (const port of p.all) {
      const why = await portProblem(port)
      if (why) { out.problems[port] = why; busy++ }
    }
  }
  writeJson('-', out)
  return busy ? 1 : 0
})
