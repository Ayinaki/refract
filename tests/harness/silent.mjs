// A 1.8 client that never answers a transaction must not be left frozen.
import path from 'node:path'
import { startCalcite } from './lib/backend.js'
import { portsFor } from './lib/ports.js'
import { MineflayerDriver } from './lib/survival/driver-mineflayer.js'
import { ServerView } from './lib/survival/server.js'
import { pluginConfig } from './lib/survival/diagnostics.js'
import { RULES } from './lib/survival/world.js'
const [plugin, dir] = process.argv.slice(2)
const task = 'steps/legacy-movement-silent'
const backend = await startCalcite({ port: portsFor(task).backend, plugin, gamemode: 'survival', copyLogTo: path.join(dir, 'silent-backend.log'), pluginConfig: pluginConfig({ trace: false, username: 'RefractBot' }) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
try {
  const server = new ServerView(backend, 'RefractBot')
  for (const r of RULES) await server.order(r)
  const report = { parseErrors: [], handlerErrors: [] }
  const client = new MineflayerDriver({ port: backend.port, protocol: 47, username: 'RefractBot', trace: path.join(dir, 'silent-trace.txt'), report, log: console.log })
  const connected = client.connect()
  let dropped = 0
  const write = client.wire.write
  client.wire.write = function (name, p) { if (name === 'transaction') { dropped++; return } return write.call(this, name, p) }
  const start = Date.now()
  await connected
  const place = async () => (await server.data('Pos')).map(n => +n.toFixed(2))
  const step = async what => {
    const from = client.position(), t = Date.now(), was = await place()
    let now, ms = null
    while (Date.now() - t < 9000) {
      await client.walkTo(from.x + 2, from.z, () => false, 300)
      now = await place()
      if (Math.hypot(now[0] - was[0], now[2] - was[2]) > 1) { ms = Date.now() - t; break }
    }
    console.log(`${what}: ${ms === null ? 'FROZEN' : `the server follows after ${ms} ms`}; client ${JSON.stringify(client.position())} server ${now}`)
  }
  await step('after the join')
  for (let n = 0; n < 3; n++) { const m = server.mark(); await server.order('tp RefractBot 8.5 -60 8.5'); await step(`teleport ${n + 1}`); console.log('   refused', server.since(m, /moved too quickly|moved wrongly/).length) }
  console.log('transactions kept back', dropped, 'ended', client.ended, JSON.stringify(report))
  await client.quit()
} finally { await backend.stop() }
