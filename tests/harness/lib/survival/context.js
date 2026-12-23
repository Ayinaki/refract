// What a stage gets. See "Adding a stage" in docs/dev/TESTING.md.
import { setTimeout as sleep } from 'node:timers/promises'
import { clientStack, describe, serverText, stackProblems } from './items.js'
import { compareState } from './compare.js'

/** The bot stands at the middle of block 8 -60 8, on the grass of the flat test world. */
export const HOME = { x: 8, y: -60, z: 8 }
export const at = (dx, dy, dz) => ({ x: HOME.x + dx, y: HOME.y + dy, z: HOME.z + dz })
export const spot = p => `${p.x} ${p.y} ${p.z}`

/**
 * Waits until the clock shows another millisecond. What the client has got by now is then older than the next `Date.now()`, so a
 * stage that looks at what came since doesn't find what it has just waited for.
 */
async function moment () { for (const now = Date.now(); Date.now() === now;) await sleep(1) }

export class StageContext {
  constructor ({ server, client, options = {}, log = () => {} }) {
    Object.assign(this, { server, client, options, log, protocol: client.protocol, username: server.username })
    this.problems = []
    this.advice = []
    this.touched = new Map()
  }

  /** Records a fault. The stage goes on, so one run shows everything that is wrong. */
  problem (text, evidence) {
    this.problems.push(evidence === undefined ? { problem: text } : { problem: text, evidence })
  }

  /** Records something worth reading that does not fail the stage. */
  advise (text) { this.advice.push(text) }

  /** Adds a block to the comparison after the stage, with the names the server may have there. */
  touch (pos, ...names) {
    const known = this.touched.get(spot(pos)) ?? new Set()
    for (const n of names) known.add(n)
    this.touched.set(spot(pos), known)
  }

  /** Waits until `ready()` is truthy and returns it, or returns null after `ms`. */
  async until (ready, ms = 3000) {
    for (const deadline = Date.now() + ms; ;) {
      this.client.alive()
      const value = await ready()
      if (value) {
        await moment()
        return value
      }
      if (Date.now() > deadline) return null
      await sleep(25)
    }
  }

  async idle (ms) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) { this.client.alive(); await sleep(Math.min(50, ms)) }
  }

  /** Puts a server block in the world and waits for it to reach the client. Returns its name there. */
  async put (pos, block) {
    const name = block.replace(/[[{].*$/, '')
    this.touch(pos, name)
    await this.server.setBlock(pos, block)
    const seen = await this.until(() => { const b = this.client.block(pos); return b && !b.air ? b : null })
    if (!seen) this.problem(`${name} at ${spot(pos)} never reached the client`)
    return seen
  }

  /**
   * Gives a stack in a known slot and waits for the client to show it. The server has to know by then that a window
   * was closed: it tells of a slot in the window it thinks is open, and the client doesn't listen for one it closed.
   */
  async give (slot, item, count = 1) {
    if (this.options.latency) await sleep(this.options.latency)
    // What lay there before would pass for the new stack until the server's answer is here.
    if (this.shown(slot)) {
      await this.server.setSlot(slot, 'air')
      if (!await this.until(() => !this.shown(slot), 2000)) this.problem(`slot ${slot} was emptied, and the client still shows ${this.shownRaw(this.client.slots()[slot])}`)
    }
    await this.server.setSlot(slot, item, count)
    const shown = await this.until(() => this.shown(slot), 2000)
    if (!shown) this.problem(`${count} ${item} put in slot ${slot} never reached the client`, this.packets(/set_slot|set_player_inventory|window_items/))
    return shown
  }

  /** The client's stack in a window slot, readable. */
  shown (slot) { return clientStack(this.protocol, this.client.slots()[slot]) }

  /** Any wire stack, readable: "12 stone", or "nothing". */
  shownRaw (raw) { return describe(clientStack(this.protocol, raw)) }

  /** Problems between a server stack and a client wire stack, recorded under `what`. */
  check (what, server, raw) {
    for (const p of stackProblems(this.protocol, server, raw)) this.problem(`${what}: ${p}`)
  }

  /** The last packets whose name matches, short enough to print. */
  packets (re, since = 0, limit = 6) {
    return this.client.packets.filter(p => p.at >= since && re.test(p.name)).slice(-limit).map(p => {
      const text = JSON.stringify(p.data, (_k, v) => typeof v === 'bigint' ? String(v) : v)
      return `${p.way} ${p.name} ${text.length > 300 ? text.slice(0, 300) + '...' : text}`
    })
  }

  /** The comparison every stage ends with. A stage may also call it in between. */
  async compare (waitMs) {
    for (const d of await compareState({ server: this.server, client: this.client, touched: this.touched, waitMs })) {
      this.problem(d.kind === 'slot' ? `slot ${d.slot}: ${d.problem}` : d.kind === 'block' ? `block ${d.at}: ${d.problem}` : d.problem)
    }
  }
}

export { sleep, describe, serverText }
