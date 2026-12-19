#!/usr/bin/env node
// Checks that every packet in an xlate-framed stream parses completely as a packet of the given
// version, state and bound. See docs/dev/TESTING.md.

import { cli, need, readInput, writeJson, run } from '../lib/cli.js'
import { validateStream } from '../lib/validate.js'

const USAGE = `usage: node bin/validate.js --version <protocol|game version> --state <state> --bound <bound>
                           [--input <file>|-] [--out <file>] [--data] [--interpreted]
                           [--prefer-supplement] [--summary]

Reads a packet stream (VarInt length, VarInt packet ID, body; no compression) and parses each
packet with minecraft-protocol's codecs for that version. Prints a JSON report.
Exit status: 0 every packet parsed with no bytes left over, 1 one or more did not, 2 usage error.

  --version            47, 779, 1.8.9, 26.4.1 ...
  --state              handshake | status | login | configuration | play
  --bound              clientbound | serverbound
  --input              the stream (default: standard input)
  --out                where the report goes (default: standard output)
  --data               include each packet's parsed fields
  --interpreted        use protodef's interpreter instead of its compiler
  --prefer-supplement  read data/supplement/pc even where minecraft-data has the version
  --summary            leave out passing packets from the report`

run(async () => {
  const { values } = cli(USAGE, {
    version: { type: 'string' },
    state: { type: 'string' },
    bound: { type: 'string' },
    input: { type: 'string' },
    out: { type: 'string' },
    data: { type: 'boolean' },
    interpreted: { type: 'boolean' },
    'prefer-supplement': { type: 'boolean' },
    summary: { type: 'boolean' }
  })
  need(values, ['version', 'state', 'bound'], USAGE)
  const stream = await readInput(values.input)
  let report
  try {
    report = validateStream(stream, {
      version: values.version,
      state: values.state,
      bound: values.bound,
      prefer: values['prefer-supplement'] ? 'supplement' : 'minecraft-data',
      compiled: !values.interpreted,
      withData: values.data
    })
  } catch (e) {
    process.stderr.write(`${e.message}\n`)
    return 2
  }
  if (values.summary) report.packets = report.packets.filter(p => !p.ok)
  writeJson(values.out, report)
  return report.ok ? 0 : 1
})
