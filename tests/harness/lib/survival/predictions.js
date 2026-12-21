// Blocks a client of 1.19 or newer has changed ahead of the server. It shows its own version until
// the server acknowledges the action's sequence number, and then what the server last said is
// there, or what was there before if the server said nothing.

/** The positions a block update packet of 1.19 or newer is about. */
function updated (name, data) {
  if (name === 'block_change') return [data.location]
  const { x, y, z } = data.chunkCoordinates
  return data.records.map(n => ({ x: x * 16 + ((n >> 8) & 15), y: y * 16 + (n & 15), z: z * 16 + ((n >> 4) & 15) }))
}

export class BlockPredictions {
  /** `read(pos)` gives the state the client shows and `write(pos, state)` changes it. */
  constructor (read, write) {
    Object.assign(this, { read, write, pending: new Map() })
  }

  has (pos) { return this.pending.has(`${pos.x} ${pos.y} ${pos.z}`) }

  predict (pos, state, sequence) {
    const id = `${pos.x} ${pos.y} ${pos.z}`
    const server = this.pending.get(id)?.server ?? this.read(pos)
    this.pending.set(id, { pos, state, sequence, server })
    this.write(pos, state)
  }

  /** After an update packet was applied: keeps the server's blocks for later, shows the predictions. */
  settle (name, data) {
    for (const { x, y, z } of updated(name, data)) {
      const p = this.pending.get(`${x} ${y} ${z}`)
      if (!p) continue
      p.server = this.read(p.pos)
      this.write(p.pos, p.state)
    }
  }

  acknowledge (sequence) {
    for (const [id, p] of this.pending) {
      if (p.sequence > sequence) continue
      this.pending.delete(id)
      if (p.server !== p.state) this.write(p.pos, p.server)
    }
  }
}
