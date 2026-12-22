// A real Velocity in front of the test server. Nobody needs one to use Refract: this checks that
// it works for those who have one. See docs/dev/TESTING.md, "Behind Velocity".
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { onCleanup, startProcess, waitForLine } from './proc.js'
import { assertFree, waitForPort } from './ports.js'
import { cacheRoot } from './paths.js'
import { removeDir } from './backend.js'

/** PaperMC's own download (https://papermc.io/downloads/velocity). It needs Java 25. */
export const VELOCITY = {
  version: '4.4.1', build: 1,
  sha256: 'b42e65870c967e066c4ec464fcebfa115658facb676e0cce6077116b094e0b78'
}

const sha256 = data => createHash('sha256').update(data).digest('hex')

/** The jar, downloaded once into the cache. Nothing but the pinned build is ever run. */
export async function velocityJar () {
  const { version, build, sha256: want } = VELOCITY
  const name = `velocity-${version}-${build}.jar`
  const file = path.join(cacheRoot(), 'velocity', name)
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === want) return file
  const url = `https://fill-data.papermc.io/v1/objects/${want}/${name}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (sha256(data) !== want) throw new Error(`${url} has the wrong checksum`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
  return file
}

/** The settings that differ from Velocity's own, all on 127.0.0.1 and in offline mode, as the bots
 * have no accounts and no keys from Mojang. */
export function velocityConfig ({ port, backendPort, forwarding }) {
  return `config-version = "2.9"
bind = "127.0.0.1:${port}"
online-mode = false
force-key-authentication = false
player-info-forwarding-mode = "${forwarding}"
forwarding-secret-file = "forwarding.secret"

[servers]
calcite = "127.0.0.1:${backendPort}"
try = ["calcite"]

[forced-hosts]

[advanced]
login-ratelimit = 0

[query]
enabled = false
port = ${port}
`
}

/** Starts Velocity in a throwaway folder. `forwarding` is `modern`, `legacy` or `none`. */
export async function startVelocity ({ port, backendPort, secret, forwarding = 'modern', java = process.env.REFRACT_JAVA || 'java', copyLogTo }) {
  const jar = await velocityJar()
  await assertFree([port])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-velocity-'))
  fs.writeFileSync(path.join(dir, 'velocity.toml'), velocityConfig({ port, backendPort, forwarding }))
  fs.writeFileSync(path.join(dir, 'forwarding.secret'), secret)
  // Velocity counts its installations through bStats unless this says no.
  fs.mkdirSync(path.join(dir, 'plugins', 'bStats'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'plugins', 'bStats', 'config.txt'), 'enabled=false\nserver-uuid=00000000-0000-0000-0000-000000000000\nlog-errors=false\n')
  const logFile = path.join(dir, 'harness-velocity.log')
  const proc = startProcess(java, ['-Xms64M', '-Xmx384M', '-jar', jar], { cwd: dir, logFile, label: 'velocity' })
  let stopping = null
  const stop = () => {
    stopping ??= (async () => {
      unregister()
      await proc.stop(15000, c => c.stdin.write('shutdown\n'))
      if (copyLogTo) try { fs.copyFileSync(logFile, copyLogTo) } catch {}
      await removeDir(dir)
    })()
    return stopping
  }
  const unregister = onCleanup(stop)
  try {
    await waitForLine(proc, /Done \([\d.,]+s\)!/, 60000, 'Velocity\'s "Done" line')
    await waitForPort(port, { timeoutMs: 10000, isAlive: proc.alive })
  } catch (e) {
    const tail = proc.lines.slice(-20).join('\n')
    await stop()
    throw new Error(`Velocity did not become ready: ${e.message}\nlast lines:\n${tail}`)
  }
  return { port, dir, proc, stop }
}

/**
 * Passes connections on from another loopback address, so the proxy sees the player come from
 * `from` while the server sees the proxy come from 127.0.0.1: only what the proxy forwards can
 * put `from` in the server's log.
 */
export async function relay ({ port, to, from }) {
  await assertFree([port])
  const sockets = new Set()
  const server = net.createServer(client => {
    const out = net.connect({ port: to, host: '127.0.0.1', localAddress: from })
    for (const [a, b] of [[client, out], [out, client]]) {
      sockets.add(a)
      a.setNoDelay()
      a.on('error', () => b.destroy())
      a.on('close', () => { sockets.delete(a); b.destroy() })
      a.pipe(b)
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  return { port, stop: () => new Promise(resolve => { for (const s of sockets) s.destroy(); server.close(resolve) }) }
}
