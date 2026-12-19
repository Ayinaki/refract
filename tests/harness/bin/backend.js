#!/usr/bin/env node
// Starts a Calcite server for tests and keeps it running until interrupted (or for --seconds),
// then stops it and removes its folder. See docs/dev/TESTING.md.

import { cli, run } from '../lib/cli.js'
import { startCalcite } from '../lib/backend.js'
import { portsFor, taskFrom } from '../lib/ports.js'

const USAGE = `usage: node bin/backend.js (--task <name> | --slot <n> | --port <p>) [options]

Starts Calcite 26.4.1 on 127.0.0.1 in a throwaway folder: offline mode, a flat four-block world,
peaceful, view distance 4. Prints one JSON line when it is ready, then runs until Ctrl+C, SIGTERM
or --seconds, and always stops the server and removes its folder.

  --calcite <exe>        default $REF/calcite-server/calcite/calcite[.exe] or REFRACT_CALCITE
  --forwarding-secret <s>  turn on Velocity modern forwarding with this secret
  --forwarding           the same with a random secret (printed in the JSON line)
  --gamemode <mode>      survival (default) or creative
  --view-distance <n>    default 4
  --seconds <n>          stop after n seconds
  --keep                 keep the server folder (its path is in the JSON line)
  --log <file>           copy the server's log here when it stops
  --stop-on-stdin-end    also stop when standard input closes (for a parent process)`

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    port: { type: 'string' },
    calcite: { type: 'string' },
    'forwarding-secret': { type: 'string' },
    forwarding: { type: 'boolean' },
    gamemode: { type: 'string' },
    'view-distance': { type: 'string' },
    seconds: { type: 'string' },
    keep: { type: 'boolean' },
    log: { type: 'string' },
    'stop-on-stdin-end': { type: 'boolean' }
  })
  const port = values.port ? Number(values.port) : portsFor(taskFrom(values)).backend
  const backend = await startCalcite({
    port,
    calcite: values.calcite,
    forwardingSecret: values['forwarding-secret'] || (values.forwarding ? true : null),
    gamemode: values.gamemode,
    viewDistance: values['view-distance'] ? Number(values['view-distance']) : undefined,
    keep: values.keep,
    copyLogTo: values.log
  })
  process.stdout.write(JSON.stringify({ ready: true, host: '127.0.0.1', port, dir: backend.dir, secret: backend.secret }) + '\n')
  await new Promise((resolve) => {
    if (values.seconds) setTimeout(resolve, Number(values.seconds) * 1000)
    if (values['stop-on-stdin-end']) {
      process.stdin.on('end', resolve)
      process.stdin.resume()
    }
    backend.proc.exited.then(resolve)
  })
  const crashed = !backend.proc.alive()
  await backend.stop()
  return crashed ? 1 : 0
})
