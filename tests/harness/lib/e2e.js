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
import { startTap } from './tap.js'
import { cacheRoot, harnessRoot } from './paths.js'
import { toProtocol, gameVersionOf } from './versions.js'

/**
 * The proxy's config file, as the harness writes it. `onlineMode` and `sessionServer` are for
 * the login probe's online runs; e2e logs in offline.
 */
export function proxyConfig ({ listenPort, backendPort, backendProtocol, secret, onlineMode = false, sessionServer = null }) {
  return [
    '# Written by the Refract test harness for one end-to-end run.',
    '[proxy]',
    `listen = "127.0.0.1:${listenPort}"`,
    `online-mode = ${onlineMode ? 'true' : 'false'}`,
    ...(sessionServer ? [`session-server = "${sessionServer}"`] : []),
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
 * What the proxy's log says went wrong in the engine: its lines for a packet a step couldn't
 * handle or that no step handled (`proxy/host.calx`, `carry`: "<step>: <name> (<id>) in
 * <protocol>: <message>").
 */
export function proxyProblems (logText) {
  return logText.split(/\r?\n/).filter(l => /\(-?\d+\) in \d+: /.test(l))
}

/**
 * Whether the backend's log shows `username` leaving because the client disconnected, as
 * vanilla logs it: "<name> lost connection: Disconnected".
 */
export function leftCleanly (logText, username) {
  return logText.split(/\r?\n/).some(l => l.includes(`${username} lost connection: Disconnected`))
}

/**
 * How far above the server's Y a client's Y lies in the overworld, where the bot's console
 * stages run. A client of 1.16.5 (754) or older has a world of y 0 to 255, so step `s754_755`
 * shows it the lowest 256 blocks of a dimension with the lowest at its y 0. Calcite's overworld
 * starts at y -64, so such a client's Y is 64 above the server's. The squid backend is a vanilla
 * server of the client's own era and moves nothing.
 */
export function consoleLiftFor (backendKind, clientProtocol) {
  return backendKind === 'calcite' && clientProtocol <= 754 ? 64 : 0
}

/**
 * Options: `client` (version), `proxy` (path), `task` or `slot`, `backend` ('calcite' or
 * 'squid'), `backendVersion` (for squid), `calcite` (exe), `logDir`, `stageTimeoutMs`,
 * `stayMs`, `tap` (default true for Calcite: check what reaches the backend), `proxyReadyMs`,
 * `log`. Never throws for a test failure: returns the report.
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
    proxy: { path: opts.proxy, port: ports.proxy, exit: null, problems: [] },
    tap: null,
    logDir,
    error: null,
    bot: null
  }
  let backend = null
  let proxy = null
  let tap = null
  const useTap = opts.tap ?? (report.backend.kind === 'calcite')
  const tapPort = ports.spare[0]
  try {
    await assertFree(useTap ? [ports.backend, ports.proxy, tapPort] : [ports.backend, ports.proxy])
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
    // The proxy talks to the backend through the tap, which checks every packet either way.
    let backendPort = ports.backend
    if (useTap) {
      tap = await startTap({ listenPort: tapPort, backendPort: ports.backend, version: backend.protocol, traceFile: path.join(logDir, 'backend-trace.txt') })
      backendPort = tapPort
      log(`checking the backend's packets on ${tapPort}`)
    }
    const configFile = path.join(logDir, 'proxy.toml')
    fs.writeFileSync(configFile, proxyConfig({ listenPort: ports.proxy, backendPort, backendProtocol: backend.protocol, secret: backend.secret }))
    const args = ['--listen', `127.0.0.1:${ports.proxy}`, '--backend', `127.0.0.1:${backendPort}`, '--config', configFile]
    const [cmd, argv] = proxyCommand(opts.proxy, args)
    report.proxy.command = [cmd, ...argv]
    if (!fs.existsSync(opts.proxy)) throw new Error(`no proxy at ${opts.proxy}`)
    log(`starting the proxy: ${[cmd, ...argv].join(' ')}`)
    proxy = startProcess(cmd, argv, { logFile: path.join(logDir, 'proxy.log'), label: 'proxy' })
    const unregisterProxy = onCleanup(() => proxy.stop(5000))
    proxy.unregister = unregisterProxy
    await waitForPort(ports.proxy, { timeoutMs: opts.proxyReadyMs ?? 30000, isAlive: proxy.alive })
    log(`the proxy listens on ${ports.proxy}; running the bot as ${report.client.gameVersion}`)
    report.bot = await runBot({ port: ports.proxy, version: clientProtocol, timeoutMs: opts.stageTimeoutMs ?? 20000, stayMs: opts.stayMs ?? 20000, log: (m) => log(`[bot] ${m}`), trace: path.join(logDir, 'bot-trace.txt'), console: backend.command ?? null, consoleLift: consoleLiftFor(report.backend.kind, clientProtocol) })
    if (!proxy.alive()) report.error = 'the proxy exited during the run'
  } catch (e) {
    report.error = e.message
  } finally {
    if (proxy) {
      const r = await proxy.stop(5000)
      proxy.unregister?.()
      report.proxy.exit = r.code ?? r.signal ?? null
    }
    if (tap) {
      report.tap = tap.report()
      await tap.close()
    }
    if (backend) await backend.stop()
  }
  try { report.proxy.problems = proxyProblems(fs.readFileSync(path.join(logDir, 'proxy.log'), 'utf8')) } catch {}
  if (report.bot && report.backend.kind === 'calcite' && report.bot.stages.some(s => s.name === 'leave' && s.ok)) {
    let backendLog = ''
    try { backendLog = fs.readFileSync(path.join(logDir, 'backend.log'), 'utf8') } catch {}
    report.backend.leftCleanly = leftCleanly(backendLog, report.bot.username)
  }
  if (!report.error && report.bot) {
    if (report.tap && !report.tap.ok) report.error = `${report.tap.serverbound.failed} serverbound and ${report.tap.clientbound.failed} clientbound packets at the backend don't parse as ${report.tap.version}'s${report.tap.streamErrors.length ? `; ${report.tap.streamErrors[0]}` : ''}`
    else if (report.proxy.problems.length) report.error = `the proxy reported ${report.proxy.problems.length} engine problems, the first: ${report.proxy.problems[0]}`
    else if (report.backend.leftCleanly === false) report.error = "the backend's log doesn't show the bot leaving with \"lost connection: Disconnected\""
  }
  report.ok = Boolean(report.bot?.ok) && !report.error
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
