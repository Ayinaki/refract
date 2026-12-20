// How far a client of each version gets through the proxy before the steps take over: the
// server list ping answered at its protocol, and the login up to the point where play (or, from
// 1.20.2, configuration) begins. For versions that can't play through the proxy yet, it is the
// part of the join that can be shown.
//
// The client is minecraft-protocol's, logging in offline. With `online` the proxy runs in online
// mode against a local session server (session-server.js): minecraft-protocol then answers the
// proxy's encryption request without asking Mojang, both sides encrypt, and the proxy asks the
// local server whether the player joined. `signedKey` gives a 1.19 to 1.19.2 client a chat
// signing key of its own making, so it answers with a salt and signature over the verify token.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import mc from 'minecraft-protocol'
import { startCalcite } from './backend.js'
import { assertFree, portsFor, waitForPort } from './ports.js'
import { onCleanup, startProcess } from './proc.js'
import { cacheRoot } from './paths.js'
import { proxyCommand, proxyConfig } from './e2e.js'
import { startSessionServer } from './session-server.js'
import { clientLibrary, gameVersionOf, toProtocol } from './versions.js'

/**
 * The server list ping at `version`: the protocol and version name the answer gives. `announce`
 * is the protocol number to put in the handshake when it isn't `version`'s own (`clientLibrary`).
 */
export async function pingAt ({ port, version, announce = null, timeoutMs = 10000 }) {
  const options = { host: '127.0.0.1', port, version, closeTimeout: timeoutMs }
  const pending = mc.ping(options)
  // minecraft-protocol sets the protocol from the version at once, and writes it on connect.
  if (announce !== null) options.protocolVersion = announce
  const res = await pending
  return { protocol: res?.version?.protocol ?? null, name: res?.version?.name ?? null, latency: res?.latency ?? null }
}

/** A key pair standing in for a player's chat signing key; Mojang's signatures on it are made up. */
function madeUpProfileKeys () {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  return { public: publicKey, private: privateKey, expiresOn: new Date(Date.now() + 3600000), signature: Buffer.alloc(512, 1), signatureV2: Buffer.alloc(512, 2) }
}

/**
 * Logs a client of `version` in through the proxy on `port`, and reports what came: compression,
 * encryption, `success`, the state the client ends in, and a kick if there was one. It waits
 * `settleMs` after the login ends to see whether the connection stays up.
 */
export function loginAt ({ port, version, announce = null, username = 'RefractBot', timeoutMs = 15000, settleMs = 1500, signedKey = false }) {
  return new Promise((resolve) => {
    const result = { compress: null, encryptionRequested: false, encrypted: false, signedResponse: false, success: null, states: [], kicked: null, error: null, ended: false }
    const options = { host: '127.0.0.1', port, version, username, auth: 'offline', hideErrors: true }
    const client = mc.createClient(options)
    if (announce !== null) options.protocolVersion = announce
    if (signedKey) {
      client.profileKeys = madeUpProfileKeys()
      result.signedResponse = true
    }
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      try { client.end('probe done') } catch {}
      resolve(result)
    }
    const timer = setTimeout(() => {
      result.error = result.error ?? `timed out after ${timeoutMs} ms`
      finish()
    }, timeoutMs)
    client.on('state', (now) => {
      result.states.push(now)
      if (now === 'play' || now === 'configuration') setTimeout(finish, settleMs)
    })
    client.on('packet', (data, meta) => {
      if (meta.state !== 'login') return
      if (meta.name === 'compress') result.compress = data.threshold
      if (meta.name === 'encryption_begin') result.encryptionRequested = true
      if (meta.name === 'success') {
        result.success = { uuid: data.uuid, username: data.username, properties: data.properties ?? null }
        result.encrypted = Boolean(client.cipher)
      }
      if (meta.name === 'disconnect') result.kicked = data.reason
    })
    client.on('kick_disconnect', (p) => { result.kicked = p.reason })
    // Once the probe is done with the client, a reset from stopping the proxy is not the login's.
    client.on('error', (e) => { if (!finished) result.error = e.message })
    client.on('end', () => {
      result.ended = true
      finish()
    })
  })
}

/**
 * Starts Calcite (Velocity forwarding), the proxy in front of it and, for `online`, the local
 * session server; pings and logs in each of `clients` in turn; stops everything.
 */
export async function runLoginProbe (opts) {
  const log = opts.log || (() => {})
  const ports = portsFor(opts.task)
  const logDir = opts.logDir || path.join(cacheRoot(), 'login-probe', `${String(opts.task).replace(/[^\w.-]/g, '_')}-${Date.now()}`)
  fs.mkdirSync(logDir, { recursive: true })
  const report = { ok: false, online: Boolean(opts.online), logDir, clients: [], sessionRequests: [], error: null }
  const sessionPort = ports.spare[1]
  let backend = null
  let proxy = null
  let session = null
  try {
    await assertFree(opts.online ? [ports.backend, ports.proxy, sessionPort] : [ports.backend, ports.proxy])
    log(`starting Calcite on ${ports.backend}`)
    backend = await startCalcite({ port: ports.backend, calcite: opts.calcite, forwardingSecret: crypto.randomBytes(16).toString('hex'), copyLogTo: path.join(logDir, 'backend.log') })
    if (opts.online) {
      session = await startSessionServer({ port: sessionPort })
      log(`session server on ${session.url}`)
    }
    const configFile = path.join(logDir, 'proxy.toml')
    fs.writeFileSync(configFile, proxyConfig({ listenPort: ports.proxy, backendPort: ports.backend, backendProtocol: 779, secret: backend.secret, onlineMode: Boolean(opts.online), sessionServer: session?.url }))
    const [cmd, argv] = proxyCommand(opts.proxy, ['--config', configFile])
    if (!fs.existsSync(opts.proxy)) throw new Error(`no proxy at ${opts.proxy}`)
    proxy = startProcess(cmd, argv, { logFile: path.join(logDir, 'proxy.log'), label: 'proxy' })
    proxy.unregister = onCleanup(() => proxy.stop(5000))
    await waitForPort(ports.proxy, { timeoutMs: 30000, isAlive: proxy.alive })
    for (const c of opts.clients) {
      const protocol = toProtocol(c)
      const version = gameVersionOf(protocol)
      const lib = clientLibrary(protocol)
      const entry = { client: c, protocol, version, library: lib.derived ? `${lib.version} announcing ${protocol}` : lib.version, ping: null, login: null }
      try {
        entry.ping = await pingAt({ port: ports.proxy, version: lib.version, announce: lib.derived ? lib.announce : null })
      } catch (e) {
        entry.ping = { error: e.message }
      }
      entry.login = await loginAt({ port: ports.proxy, version: lib.version, announce: lib.derived ? lib.announce : null, signedKey: Boolean(opts.signedKey) && (protocol === 759 || protocol === 760) })
      log(`${version} (${protocol}): ping ${JSON.stringify(entry.ping)}; login ${JSON.stringify(entry.login)}`)
      report.clients.push(entry)
    }
    if (!proxy.alive()) report.error = 'the proxy exited during the run'
  } catch (e) {
    report.error = e.message
  } finally {
    if (proxy) {
      await proxy.stop(5000)
      proxy.unregister?.()
    }
    if (session) {
      report.sessionRequests = session.requests
      await session.close()
    }
    if (backend) await backend.stop()
  }
  report.ok = !report.error && report.clients.every((c) => c.ping?.protocol === c.protocol && c.login?.success && !c.login.error && (!opts.online || c.login.encrypted))
  fs.writeFileSync(path.join(logDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
