// Refract's resource packs in a real client's run: hands out the ones the plugin made on the server,
// and answers the game's question about them as a player would.

import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { items } from '../../../../tools/textures/data.js'
import { above, below } from '../../../../tools/textures/mappings.js'
import { toProtocol } from '../versions.js'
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
 * Says yes or no to the question the game opens over itself. Up to 1.16 its two buttons sit in the
 * same place. Later they move with the length of the text, and the keyboard reaches them: yes first.
 */
export async function answerPack ({ client, display, version, answer }) {
  const [major, minor] = version.split('.').map(Number)
  if (major > 1 || minor > 16) {
    for (const key of answer === 'yes' ? ['Tab', 'Return'] : ['Tab', 'Tab', 'Return']) {
      display.key(key)
      await sleep(300)
    }
    return
  }
  const width = display.width / GUI_SCALE
  const height = display.height / GUI_SCALE
  const x = width / 2 - 155 + (answer === 'yes' ? 75 : 235)
  const y = Math.floor(height / 6) + 106
  display.pointer(x * GUI_SCALE, y * GUI_SCALE)
  await sleep(300)
  await client.leftClick()
}

/** The items the game `version` lacks, which it sees by the pack or as stand-ins. */
export function newerItems (version) {
  const protocol = toProtocol(version)
  const [down, up] = [below(protocol, 'item'), above(protocol, 'item')]
  return [...items.values()].filter(i => up[down[i.id]] !== i.id).map(i => i.name)
}
