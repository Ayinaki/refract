// The legacy client posts /join locally. Only a single matching hasJoined
// lookup can receive an identity. Never print the request URLs or credentials.
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'

const verify = '/session/minecraft/hasJoined'

export async function startLegacySession (port) {
  let active
  const server = http.createServer(async (req, res) => {
    const attempt = active
    const reject = () => res.writeHead(400).end('{"error":"unexpected request"}')
    if (!attempt) return reject()
    const url = new URL(req.url, 'http://127.0.0.1')
    if (req.method === 'POST' && req.url === '/session/minecraft/join') {
      attempt.joins++
      try {
        let body = ''
        for await (const part of req) {
          body += part
          if (body.length > 4096) return reject()
        }
        const { accessToken, selectedProfile, serverId } = JSON.parse(body)
        if (attempt.joins !== 1 || attempt.lookups || accessToken !== attempt.token ||
            selectedProfile !== attempt.profile || typeof serverId !== 'string' ||
            !/^-?[0-9a-f]{1,40}$/.test(serverId)) return reject()
        attempt.digest = serverId
        return res.writeHead(204).end()
      } catch {
        return reject()
      }
    }
    attempt.lookups++
    if (req.method !== 'GET' || url.pathname !== verify || url.searchParams.size !== 2 ||
        url.searchParams.get('username') !== attempt.name || !attempt.digest ||
        url.searchParams.get('serverId') !== attempt.digest || attempt.lookups !== 1 || attempt.joins !== 1) return reject()
    attempt.verified = true
    if (attempt.refuse) return res.writeHead(204).end()
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      id: attempt.profile, name: attempt.name, properties: []
    }))
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return {
    url: origin + verify,
    begin (name, refuse) {
      const uuid = randomUUID()
      const attempt = {
        name, refuse, profile: uuid.replaceAll('-', ''), token: randomUUID(),
        joins: 0, lookups: 0, verified: false
      }
      active = attempt
      return {
        origin, uuid, name, profile: attempt.profile, token: attempt.token,
        matches: () => attempt.verified && attempt.joins === 1 && attempt.lookups === 1,
        counts: () => ({ joins: attempt.joins, lookups: attempt.lookups })
      }
    },
    close: () => new Promise(resolve => server.close(resolve))
  }
}
