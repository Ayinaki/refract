// Refract's resource packs in a real client's run: hands out the ones the plugin made on the server,
// and answers the game's question about them as a player would.

import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { GUI_SCALE, sleep } from './client.js'

/** Where the plugin keeps its packs, in the server's folder. */
export const PACKS = path.join('plugins', 'refract', 'files', 'textures')

/** What Refract logs when they are all there. */
export const READY = /Newer textures are ready/

/** Serves the .zip files in `dir` and nothing else. `sent` lists the ones a client has taken. */
export async function servePacks ({ dir, port }) {
  const sent = []
  const server = http.createServer((req, res) => {
    const file = path.basename(req.url)
    const at = path.join(dir, file)
    if (!/^[0-9a-f]{40}\.zip$/.test(file) || !fs.existsSync(at)) { res.writeHead(404); res.end(); return }
    const body = fs.readFileSync(at)
    sent.push(file)
    res.writeHead(200, { 'content-type': 'application/zip', 'content-length': body.length })
    res.end(body)
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  return { sent, url: `http://127.0.0.1:${server.address().port}/`, stop: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }) }
}

/**
 * Clicks yes or no in the question the game opens over itself. Its two buttons sit in the same place
 * in 1.8.9 and 1.16.5; look at the picture before you trust it in another version.
 */
export async function answerPack ({ client, display, answer }) {
  const width = display.width / GUI_SCALE
  const height = display.height / GUI_SCALE
  const x = width / 2 - 155 + (answer === 'yes' ? 75 : 235)
  const y = Math.floor(height / 6) + 106
  display.pointer(x * GUI_SCALE, y * GUI_SCALE)
  await sleep(300)
  await client.leftClick()
}
