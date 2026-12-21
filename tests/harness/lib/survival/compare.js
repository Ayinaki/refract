// Client against server: the whole inventory and every block a stage touched. Any stage, in this
// suite or another, can call `compareState`.
import { setTimeout as sleep } from 'node:timers/promises'
import { blockIndex } from '../accuracy.js'
import { targetData } from '../registry-audit.js'
import { loadVersion } from '../versions.js'
import { clientStack, describe, stackProblems } from './items.js'

const indexes = new Map()
export function blockNames (protocol) {
  if (!indexes.has(protocol)) indexes.set(protocol, blockIndex(protocol, targetData(loadVersion(protocol)).blockRows))
  return indexes.get(protocol)
}

/** Differences between 46 server slots and 46 client wire stacks. Crafting slots are skipped. */
export function inventoryDiff (protocol, server, client) {
  const out = []
  for (let slot = 5; slot < 46; slot++) {
    for (const problem of stackProblems(protocol, server[slot], client[slot])) {
      out.push({ kind: 'slot', slot, problem, server: describe(server[slot]), client: describe(clientStack(protocol, client[slot])) })
    }
  }
  return out
}

/** Whether what the client shows can stand for the server's block. */
export function blockProblem (protocol, server, client) {
  if (server === null) return 'the server has none of the blocks this stage expects here'
  if (!client || client.name == null) return `server has ${server}, client shows an unknown or unloaded block`
  if ((server === 'air') !== client.air) return `server has ${server}, client shows ${client.name}`
  if (client.name !== server && blockNames(protocol).names.has(server)) return `server has ${server}, client shows ${client.name} although it knows ${server}`
}

/**
 * Compares after `waitMs`, long enough for a rollback or a late slot update. A difference is read
 * twice, half a second apart, so an update still on its way is not reported.
 * `touched` maps "x y z" to the block names the server may have there.
 */
export async function compareState ({ server, client, touched = new Map(), waitMs = 1000 }) {
  const read = async () => {
    const out = inventoryDiff(client.protocol, await server.inventory(), client.slots())
    const cursor = client.cursor()
    if (cursor) out.push({ kind: 'cursor', problem: `the client still holds ${describe(clientStack(client.protocol, cursor))} on its cursor` })
    for (const [at, names] of touched) {
      const [x, y, z] = at.split(' ').map(Number)
      const pos = { x, y, z }
      const problem = blockProblem(client.protocol, await server.block(pos, ['air', ...names]), client.block(pos))
      if (problem) out.push({ kind: 'block', at, problem })
    }
    return out
  }
  await sleep(waitMs)
  const first = await read()
  if (!first.length) return first
  await sleep(500)
  return read()
}
