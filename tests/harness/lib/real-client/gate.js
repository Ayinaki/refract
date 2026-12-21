// The door the client knocks on. It passes every byte on as it came, and does two things a direct
// connection cannot: it lets the client in only once `open` resolves, and it can make each way
// some milliseconds late, like a player who is not in the same building.
//
// The first matters from 1.14 to 1.19.4. Told to join at start, those clients connect while their
// textures and models are still loading. On a slow machine the world arrives first and the client
// crashes in its own renderer, on Mojang's own server as well.

import net from 'node:net'

/** Sends what `from` says to `to`, `ms` late, in order. */
function carry (from, to, ms) {
  if (!ms) { from.pipe(to); return }
  from.on('data', (chunk) => setTimeout(() => { if (!to.destroyed) to.write(chunk) }, ms))
  from.on('end', () => setTimeout(() => to.end(), ms))
}

export async function startGate ({ port, to, latencyMs = 0, open = async () => {} }) {
  const sockets = new Set()
  const gate = net.createServer(async (client) => {
    sockets.add(client)
    client.setNoDelay(true)
    client.on('error', () => client.destroy())
    client.pause()
    await open()
    if (client.destroyed) return
    const server = net.connect({ host: '127.0.0.1', port: to })
    sockets.add(server)
    server.setNoDelay(true)
    server.on('error', () => client.destroy())
    client.on('close', () => server.destroy())
    server.on('close', () => setTimeout(() => client.destroy(), latencyMs))
    carry(client, server, latencyMs)
    carry(server, client, latencyMs)
    client.resume()
  })
  await new Promise((resolve, reject) => { gate.once('error', reject); gate.listen(port, '127.0.0.1', resolve) })
  return {
    port: gate.address().port,
    stop: () => new Promise((resolve) => { for (const s of sockets) s.destroy(); gate.close(resolve) })
  }
}
