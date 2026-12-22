// The server's own state, read through its console. Nothing here looks at a client.
import { setTimeout as sleep } from 'node:timers/promises'
import { parseSnbt } from './snbt.js'

const EQUIPMENT = { head: 5, chest: 6, legs: 7, feet: 8, offhand: 45 }
const bare = name => name.replace(/^minecraft:/, '')

/** A server stack in the form the suite compares: bare name, count and components. */
export function serverStack (tag) {
  if (!tag || !tag.id || tag.id === 'minecraft:air') return null
  return { name: bare(tag.id), count: tag.count ?? 1, components: tag.components ?? {} }
}

/** The server's inventory list and equipment, as slots of the player's own window (0 to 45). */
export function windowSlots (inventory, equipment = {}) {
  const slots = Array(46).fill(null)
  for (const tag of inventory) slots[tag.Slot < 9 ? tag.Slot + 36 : tag.Slot] = serverStack(tag)
  for (const [part, slot] of Object.entries(EQUIPMENT)) if (equipment[part]) slots[slot] = serverStack(equipment[part])
  return slots
}

/** Calcite's console feedback for the lines a command printed. */
export function feedback (lines) {
  return lines.map(l => /System chat: (.*)$/.exec(l)?.[1]).filter(l => l !== undefined)
}

export class ServerView {
  constructor (backend, username) {
    this.backend = backend
    this.username = username
    this.queue = Promise.resolve()
    this.serial = 0
    this.unloaded = 0
    this.slowest = 0
    this.patience = 15000
  }

  /**
   * Runs one console command and returns its feedback. The console prints no command IDs, so a
   * read of a storage key nobody else uses follows it and marks where its output ends. Unlike
   * `say`, that marker never reaches a client. `slowest` keeps the longest wait for an answer,
   * normally a tick or two.
   */
  ask (command) {
    const run = async () => {
      const lines = this.backend.proc.lines
      const from = lines.length
      const mark = `refract:mark${++this.serial}`
      this.backend.command(command)
      this.backend.command(`data get storage ${mark}`)
      const sent = Date.now()
      for (const deadline = sent + this.patience; ;) {
        const end = lines.findIndex((l, n) => n >= from && l.includes(mark))
        this.slowest = Math.max(this.slowest, Date.now() - sent)
        if (end >= 0) {
          // A command that was given up on may have been answered since, up to its own mark.
          const late = lines.findLastIndex((l, n) => n >= from && n < end && l.includes('refract:mark'))
          return feedback(lines.slice(late < 0 ? from : late + 1, end))
        }
        if (Date.now() > deadline) throw new Error(`the console never answered "${command}"`)
        await sleep(10)
      }
    }
    const answer = this.queue.then(run)
    this.queue = answer.catch(() => {})
    return answer
  }

  /** A place in the server log, and the lines since then that match. */
  mark () { return this.backend.proc.lines.length }
  since (mark, re) { return this.backend.proc.lines.slice(mark).filter(l => re.test(l)) }

  /**
   * `ask`, for a command about a place. Right after a join or a teleport the server may still be
   * loading the ground, and a busy one has said so of the place the player was standing in.
   * `unloaded` counts those answers.
   */
  async askLoaded (command, ms = 5000) {
    for (const deadline = Date.now() + ms; ; await sleep(100)) {
      const answer = await this.ask(command)
      if (!answer.some(l => /not loaded/.test(l)) || Date.now() > deadline) return answer
      this.unloaded++
    }
  }

  /** `askLoaded`, for a command that must work: feedback saying otherwise throws. */
  async order (command) {
    const answer = await this.askLoaded(command)
    const bad = answer.find(l => /<--\[HERE\]|Incorrect argument|Unknown or incomplete|not loaded|No player was found/.test(l))
    if (bad) throw new Error(`"${command}" failed: ${answer.join(' / ')}`)
    return answer
  }

  async data (path) {
    const answer = await this.ask(`data get entity ${this.username} ${path}`)
    const hit = answer.map(l => /has the following entity data: (.*)$/.exec(l)).find(Boolean)
    return hit ? parseSnbt(hit[1]) : null
  }

  async inventory () {
    return windowSlots(await this.data('Inventory') ?? [], await this.data('equipment') ?? {})
  }

  /** How many of `item` the player holds in all, by `clear` with a count of 0. */
  async count (item) {
    const answer = await this.ask(`clear ${this.username} minecraft:${item} 0`)
    return Number(/Found (\d+) matching/.exec(answer.join('\n'))?.[1] ?? 0)
  }

  async hasBlock (pos, block) {
    const answer = await this.askLoaded(`execute if block ${pos.x} ${pos.y} ${pos.z} minecraft:${block}`)
    if (answer.some(l => l.startsWith('Test passed'))) return true
    if (answer.some(l => l.startsWith('Test failed'))) return false
    throw new Error(`cannot read the block at ${pos.x} ${pos.y} ${pos.z}: ${answer.join(' / ')}`)
  }

  /** A block entity's data at `path`, or null where there is none. */
  async blockData (pos, path = '') {
    const answer = await this.askLoaded(`data get block ${pos.x} ${pos.y} ${pos.z} ${path}`.trim())
    const hit = answer.map(l => /has the following block data: (.*)$/.exec(l)).find(Boolean)
    return hit ? parseSnbt(hit[1]) : null
  }

  /** What a container block holds, by slot, or the player's ender chest for `{ ender: true }`. */
  async items (pos) {
    return new Map((await (pos.ender ? this.data('EnderItems') : this.blockData(pos, 'Items')) ?? []).map(tag => [tag.Slot, serverStack(tag)]))
  }

  /** The first of `candidates` the server has at `pos`, or null: no command names a block. */
  async block (pos, candidates) {
    for (const name of candidates) if (await this.hasBlock(pos, name)) return name
    return null
  }

  /** Every item entity near the player. */
  async drops () {
    const answer = await this.ask(`execute at ${this.username} as @e[type=minecraft:item,distance=..12] run data get entity @s Item`)
    return answer.map(l => /has the following entity data: (.*)$/.exec(l)).filter(Boolean).map(m => serverStack(parseSnbt(m[1])))
  }

  setBlock (pos, block) {
    return this.order(`setblock ${pos.x} ${pos.y} ${pos.z} minecraft:${block}`)
  }

  /** Puts a stack in a slot of the player's own window. */
  setSlot (slot, item, count = 1) {
    const at = slot === 45 ? 'weapon.offhand' : slot >= 36 ? `hotbar.${slot - 36}` : `inventory.${slot - 9}`
    return this.order(`item replace entity ${this.username} ${at} with minecraft:${item} ${count}`)
  }
}
