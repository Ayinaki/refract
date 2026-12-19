// One end-to-end run: backend, proxy in front of it, bot through the proxy, teardown.
// The proxy's command line and config file are the contract in docs/dev/TESTING.md,
// "The proxy's command line".

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startCalcite } from './backend.js'
import { assertFree, portsFor, waitForPort } from './ports.js'
import { onCleanup, startProcess, waitForLine } from './proc.js'
import { runBot } from './bot.js'
import { cacheRoot, harnessRoot } from './paths.js'
import { toProtocol, gameVersionOf } from './versions.js'

/** The proxy's config file, as the harness writes it. */
export function proxyConfig ({ listenPort, backendPort, backendProtocol, secret }) {
  return [
    '# Written by the Refract test harness for one end-to-end run.',
    '[proxy]',
    `listen = "127.0.0.1:${listenPort}"`,
    'online-mode = false',
    '',
    '[backend]',
    `address = "127.0.0.1:${backendPort}"`,
    `protocol = ${backendProtocol}`,
    `forwarding = "${secret ? 'velocity' : 'none'}"`,
    ...(secret ? [`secret = "${secret}"`] : []),
    ''
  ].join('\n')
}

/** The command that starts a proxy: a .js or .mjs path runs with this Node. */
export function proxyCommand (proxy, args) {
  if (/\.(c|m)?js$/.test(proxy)) return [process.execPath, [proxy, ...args]]
  return [proxy, args]
}

async function startSquid ({ port, version, logFile }) {
  const proc = startProcess(process.execPath, [path.join(harnessRoot(), 'bin', 'squid.js'), '--port', String(port), '--version', version, '--gamemode', 'creative'], { logFile, label: 'flying-squid' })
  const unregister = onCleanup(() => proc.stop(5000))
  try {
    await waitForLine(proc, /^ready \d+/, 60000, 'flying-squid ready')
  } catch (e) {
    await proc.stop(2000)
    unregister()
    throw e
  }
  return {
    port,
    proc,
    protocol: toProtocol(version),
    secret: null,
    async stop () { unregister(); await proc.stop(5000, (c) => c.stdin.end()) }
  }
}

/**
 * Options: `client` (version), `proxy` (path), `task` or `slot`, `backend` ('calcite' or
 * 'squid'), `backendVersion` (for squid), `calcite` (exe), `logDir`, `stageTimeoutMs`,
 * `proxyReadyMs`, `log`. Never throws for a test failure: returns the report.
 */
export async function runE2E (opts) {
  const log = opts.log || (() => {})
  const ports = portsFor(opts.task)
  const logDir = opts.logDir || path.join(cacheRoot(), 'e2e', `${String(opts.task).replace(/[^\w.-]/g, '_')}-${Date.now()}`)
  fs.mkdirSync(logDir, { recursive: true })
  const clientProtocol = toProtocol(opts.client)
  const report = {
    ok: false,
    client: { protocol: clientProtocol, gameVersion: gameVersionOf(clientProtocol) },
    backend: { kind: opts.backend || 'calcite', port: ports.backend },
    proxy: { path: opts.proxy, port: ports.proxy, exit: null },
    logDir,
    error: null,
    bot: null
  }
  let backend = null
  let proxy = null
  try {
    await assertFree([ports.backend, ports.proxy])
    if (report.backend.kind === 'squid') {
      if (!opts.backendVersion) throw new Error('--backend squid needs --backend-version')
      log(`starting flying-squid ${opts.backendVersion} on ${ports.backend}`)
      backend = await startSquid({ port: ports.backend, version: opts.backendVersion, logFile: path.join(logDir, 'backend.log') })
    } else {
      log(`starting Calcite on ${ports.backend}`)
      backend = await startCalcite({
        port: ports.backend,
        calcite: opts.calcite,
        forwardingSecret: crypto.randomBytes(16).toString('hex'),
        gamemode: 'creative',
        copyLogTo: path.join(logDir, 'backend.log')
      })
      backend.protocol = 779
    }
    report.backend.protocol = backend.protocol
    const configFile = path.join(logDir, 'proxy.toml')
    fs.writeFileSync(configFile, proxyConfig({ listenPort: ports.proxy, backendPort: ports.backend, backendProtocol: backend.protocol, secret: backend.secret }))
    const args = ['--listen', `127.0.0.1:${ports.proxy}`, '--backend', `127.0.0.1:${ports.backend}`, '--config', configFile]
    const [cmd, argv] = proxyCommand(opts.proxy, args)
    report.proxy.command = [cmd, ...argv]
    if (!fs.existsSync(opts.proxy)) throw new Error(`no proxy at ${opts.proxy}`)
    log(`starting the proxy: ${[cmd, ...argv].join(' ')}`)
    proxy = startProcess(cmd, argv, { logFile: path.join(logDir, 'proxy.log'), label: 'proxy' })
    const unregisterProxy = onCleanup(() => proxy.stop(5000))
    proxy.unregister = unregisterProxy
    await waitForPort(ports.proxy, { timeoutMs: opts.proxyReadyMs ?? 30000, isAlive: proxy.alive })
    log(`the proxy listens on ${ports.proxy}; running the bot as ${report.client.gameVersion}`)
    report.bot = await runBot({ port: ports.proxy, version: clientProtocol, timeoutMs: opts.stageTimeoutMs ?? 20000, log: (m) => log(`[bot] ${m}`) })
    if (!proxy.alive()) report.error = 'the proxy exited during the run'
    report.ok = report.bot.ok && !report.error
  } catch (e) {
    report.error = e.message
  } finally {
    if (proxy) {
      const r = await proxy.stop(5000)
      proxy.unregister?.()
      report.proxy.exit = r.code ?? r.signal ?? null
    }
    if (backend) await backend.stop()
  }
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
