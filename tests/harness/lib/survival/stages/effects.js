// Every lasting effect of the server's version, one at a time: the client shows it under its own name
// with its strength and time, and it goes when it is cleared. An effect the client lacks may not turn
// into one that changes how it moves, sees or digs.
import { loadVersion } from '../../versions.js'
import fs from 'node:fs'
import path from 'node:path'
import { listen, registry } from '../player.js'

const INSTANT = new Set(['InstantHealth', 'InstantDamage', 'Saturation'])
// What the client works out by itself from an effect it has. Speed and Slowness aren't here: the
// server sends the speed itself, as an attribute.
const FELT = new Set(['Haste', 'MiningFatigue', 'JumpBoost', 'Nausea', 'Blindness', 'NightVision', 'Invisibility', 'Levitation', 'SlowFalling', 'ConduitPower', 'DolphinsGrace', 'Darkness', 'Weaving'])
// Darkness is a fog that closes in, and Blindness is the only thing like it before 1.19.
const MEANT = { Darkness: 'Blindness' }
const SECONDS = 30
const vanilla = name => name === 'BadLuck' ? 'unluck' : name.replace(/(?!^)([A-Z])/g, '_$1').toLowerCase()

export default {
  name: 'effects',
  timeoutMs: 120000,
  async run (ctx) {
    const { server, client, username: me } = ctx
    const all = JSON.parse(fs.readFileSync(path.join(loadVersion(779, { prefer: 'supplement' }).dataDir, 'effects.json'), 'utf8')).map(e => e.name)
    const names = new Map(registry(client, 'effects').map(e => [e.id, e.name === 'Unluck' ? 'BadLuck' : e.name]))
    const has = new Set(names.values())
    const now = new Map()
    const stop = listen(client, (name, p) => {
      if (p?.entityId !== client.selfId()) return
      if (name === 'entity_effect') now.set(p.effectId, p)
      if (name === 'remove_entity_effect') now.delete(p.effectId)
    })
    const rows = {}
    try {
      await server.ask(`effect clear ${me}`)
      await ctx.idle(200)
      now.clear()
      for (const name of all.filter(n => !INSTANT.has(n))) {
        await server.order(`effect give ${me} minecraft:${vanilla(name)} ${SECONDS} 1`)
        const shown = await ctx.until(() => now.size && [...now.values()], has.has(name) ? 1000 : 150) ?? []
        const as = shown.map(p => names.get(p.effectId) ?? `effect ${p.effectId}`)
        const row = rows[name] = { as: as.join(' and ') || null, amplifier: shown[0]?.amplifier, duration: shown[0]?.duration, flags: shown[0]?.flags ?? shown[0]?.hideParticles }
        if (has.has(name)) {
          if (as.length !== 1 || as[0] !== name) ctx.problem(`${name}: the client shows ${row.as ?? 'nothing'}`)
          else if (row.amplifier !== 1 || Math.abs(row.duration - SECONDS * 20) > 20) ctx.problem(`${name}: the client shows strength ${row.amplifier} for ${row.duration} ticks, not 1 for ${SECONDS * 20}`)
        } else if (row.as !== MEANT[name] && as.some(a => FELT.has(a) || a.startsWith('effect'))) ctx.problem(`${name}, which the client lacks, becomes ${row.as}`)
        await server.ask(`effect clear ${me}`)
        if (!await ctx.until(() => !now.size, 1000)) { ctx.problem(`${name}: the client still has ${[...now.keys()].map(id => names.get(id))} after it was cleared`); now.clear() }
      }

      // One without an end. From 1.19.4 the time is -1; older clients count down whatever they get.
      await server.order(`effect give ${me} minecraft:speed infinite`)
      const endless = await ctx.until(() => [...now.values()][0], 1000)
      rows.endless = endless?.duration
      if (!endless) ctx.problem('an effect without an end never reaches the client')
      else if (client.protocol >= 762 ? endless.duration !== -1 : endless.duration < 32767) ctx.problem(`an effect without an end lasts ${endless.duration} ticks on the client`)
    } finally {
      stop()
      await server.ask(`effect clear ${me}`)
    }
    return { rows }
  }
}
