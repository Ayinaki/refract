// The resource packs Refract offers, as a player who says yes to them meets them.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from '../paths.js'

/** What the plugin logs once its packs are made and players are offered them. */
export const READY = /Newer textures are ready/
// The plugin starts over at its second look for work that stands still, 35 s apart.
export const READY_WITHIN = 150000

/** Turns the packs on for every version that has one. */
export const PACKS_ON = 'newer_textures = true\nnewer_textures_1_8 = true\n'
/** Turns them off. A bot that joins again once they are made would be asked, and the world waits for its answer. */
export const PACKS_OFF = 'newer_textures = false\n'

/** Whether Refract makes a pack for this version. */
export function hasPack (protocol) {
  const { packs } = JSON.parse(fs.readFileSync(path.join(repoRoot(), 'tools', 'textures', 'made.json')))
  return packs.some(p => p.protocols.includes(protocol))
}

/**
 * Answers every offer the way the game does when the player says yes: accepted, the download, and
 * loaded or failed. Call it right after `connect`, before that has been waited for. Returns the
 * offers, each with its `url`, and once it is answered `done`, with `loaded` or an `error`.
 */
export function takePacks (client) {
  const offers = []
  const modern = client.protocol > 775
  const reply = (offer, result) => {
    const answer = { hash: offer.hash, uuid: offer.uuid, result }
    if (modern) client.client.send('resource_pack_receive', answer)
    else client.wire.write('resource_pack_receive', answer)
  }
  const take = async offer => {
    const row = { url: offer.url }
    offers.push(row)
    try {
      reply(offer, 3)
      const response = await fetch(offer.url)
      const sha1 = crypto.createHash('sha1').update(Buffer.from(await response.arrayBuffer())).digest('hex')
      const good = response.status === 200 && sha1 === offer.hash
      if (good) row.loaded = true
      else row.error = `the download gave ${response.status} and ${sha1}, not ${offer.hash}`
      reply(offer, good ? 0 : 2)
    } catch (e) {
      row.error = e.message
    }
    row.done = true
  }
  if (modern) {
    const observe = client.observe
    client.observe = function (name, p) {
      if (name === 'add_resource_pack') take(p)
      return observe.call(this, name, p)
    }
  } else client.wire.on(client.protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', take)
  return offers
}
