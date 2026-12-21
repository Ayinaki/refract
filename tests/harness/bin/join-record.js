#!/usr/bin/env node
// Records what Calcite sends a 26.4.1 client that knows no data pack, from the configuration to a few
// seconds of play. Refract answers `select_known_packs` that way for every client, so this is what the
// chain translates; `capture` records a client that has the core pack, and its registry entries
// come without data. See docs/dev/TESTING.md, "What a join hands the client".
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { cli, run, need } from '../lib/cli.js'
import { startCalcite } from '../lib/backend.js'
import { frame } from '../lib/framing.js'
import { ModernClient } from '../lib/modern-wire.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { loadVersion } from '../lib/versions.js'

const USAGE = `usage: node bin/join-record.js (--task <name> | --slot <n>) --out <file> [options]

Starts Calcite, joins it as a 26.4.1 client without data packs and writes the server's packets, in
xlate framing, from the first one of the configuration on.

  --commands <file>  console commands to run once the player is in, one per line
  --seconds <n>      how long to record after joining (default 3)
  --max-chunks <n>   keep the first n chunk packets (default 9)
  --calcite <exe>    default $REF/calcite-server/calcite/calcite[.exe]`

const NAME = 'JoinRecord'

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    out: { type: 'string' },
    commands: { type: 'string' },
    seconds: { type: 'string', default: '3' },
    'max-chunks': { type: 'string', default: '9' },
    calcite: { type: 'string' }
  })
  need(values, ['out'], USAGE)
  const version = loadVersion(779)
  const commands = values.commands ? fs.readFileSync(values.commands, 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')) : []
  const server = await startCalcite({ port: portsFor(taskFrom(values)).base, calcite: values.calcite })
  const frames = []
  const counts = {}
  try {
    let chunks = 0
    let spawned = false
    const report = { server: { host: '127.0.0.1', port: server.port }, username: NAME, client: {}, parseErrors: [], handlerErrors: [] }
    const client = new ModernClient(version, report, null, (name, data) => {
      const last = frames.at(-1)
      if (name === 'map_chunk' && ++chunks > Number(values['max-chunks'])) frames.pop()
      else if (last) counts[name] = (counts[name] ?? 0) + 1
      if (name === 'position') {
        client.send('teleport_confirm', { teleportId: data.teleportId, x: data.x, y: data.y, z: data.z, yaw: data.yaw, pitch: data.pitch })
        spawned = true
      }
    })
    client.record = (state, payload) => { if (state === 'configuration' || state === 'play') frames.push(frame(payload)) }
    client.connect()
    for (let i = 0; !spawned; i++) {
      if (client.failure) throw client.failure
      if (i > 200) throw new Error('the player never spawned')
      await sleep(50)
    }
    client.send('player_loaded')
    for (const line of commands) server.command(line)
    await sleep(1000 * Number(values.seconds))
    client.leaving = true
    client.socket.end()
    await client.closed
    if (client.failure) throw client.failure
  } finally {
    await server.stop()
  }
  fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true })
  fs.writeFileSync(values.out, Buffer.concat(frames))
  process.stdout.write(JSON.stringify(counts) + '\n')
})
