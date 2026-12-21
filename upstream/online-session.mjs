// Evidence for one online login. Only the test service and the bot pipe see
// the session identifier. Callers report booleans and counts, never the URL.
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import { parseSessionRecord } from '../tests/harness/lib/capture.js'
import { loginAt } from '../tests/harness/lib/login-probe.js'
import { parsePacket } from '../tests/harness/lib/protocol.js'
import { loadVersion } from '../tests/harness/lib/versions.js'

const endpoint = '/session/minecraft/hasJoined'

// 1.21.11 shares the handshake, login start and disconnect with 776 and 777.
// The wire test checks the library's actual announcement and login start.
export function legacyLogin (port, protocol, username) {
  return loginAt({ port, version: '1.21.11', announce: protocol, username })
}

/** Unlike an offline UUID, a fresh UUID proves the login used this reply. */
export async function startSession (port) {
  let active
  const server = http.createServer((req, res) => {
    if (!active) return res.writeHead(400).end()
    const url = new URL(req.url, 'http://127.0.0.1')
    const query = url.searchParams
    const digest = query.get('serverId')
    const valid = req.method === 'GET' && url.pathname === endpoint &&
      query.size === 2 && query.get('username') === active.name && /^[0-9A-V]{40}$/.test(digest)
    const status = !valid ? 400 : active.refuse ? 204 : 200
    active.requests.push({ digest, status })
    if (status !== 200) return res.writeHead(status).end()
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      id: active.uuid.replaceAll('-', ''), name: active.name, properties: []
    }))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${server.address().port}${endpoint}`,
    begin (name, refuse = false) {
      const requests = []
      active = { name, refuse, uuid: randomUUID(), requests }
      return {
        uuid: active.uuid,
        count: () => requests.length,
        matches (protocol, lines) {
          const markers = lines.filter(line => line.startsWith('hasJoined '))
          const [request] = requests
          return requests.length === 1 && request.status === (refuse ? 204 : 200) &&
            markers.length === 1 && markers[0] === `hasJoined ${protocol} ${name} ${request.digest}`
        }
      }
    },
    close: () => new Promise(resolve => server.close(resolve))
  }
}

/** Decode the actual clientbound login, including the server's reason for closing. */
export function loginEvidence (protocol, record) {
  if (!record?.length) throw new Error(`missing session bot record for ${protocol}`)
  const version = loadVersion(protocol)
  const entries = parseSessionRecord(record)
  const login = entries.filter(e => e.state === 'login').map(e => {
    const p = parsePacket(version, 'login', 'toClient', e.payload)
    if (!p.parsed || !p.consumed) throw new Error(`invalid ${protocol} login packet ${p.id}`)
    return p
  })
  const success = login.filter(p => p.name === 'success')
  const disconnects = login.filter(p => p.name === 'disconnect')
  const reason = disconnects.length === 1 ? JSON.parse(disconnects[0].data.reason) : null
  return {
    authenticatedKey: login.filter(p => p.name === 'key').length === 1 &&
      login.some(p => p.name === 'key' && p.data.shouldAuthenticate),
    profile: success.length === 1 ? success[0].data : null,
    playing: entries.some(e => e.state === 'play') && disconnects.length === 0,
    reason: reason?.translate,
    disconnected: disconnects.length === 1 && login.at(-1) === disconnects[0] &&
      !success.length && entries.every(e => !e.state || e.state === 'login')
  }
}
