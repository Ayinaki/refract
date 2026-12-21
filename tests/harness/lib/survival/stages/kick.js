// The ways a server shows a player out: kicked, banned while playing, and refused at login. A
// second player takes them, so that the suite's own bot stays connected.
import { clientLibrary } from '../../versions.js'
import { loginAt } from '../../login-probe.js'
import { component, languageOf, plainText, rawKeys } from '../text.js'

const NAME = 'RefractGuest'

export default {
  name: 'kick',
  timeoutMs: 90000,
  async run (ctx) {
    const { server, client, protocol } = ctx
    const language = languageOf(protocol)
    const shown = []
    const check = (what, raw) => {
      if (raw == null) return ctx.problem(`${what}: the client was not told why`)
      const text = plainText(component(raw))
      shown.push({ what, text, raw: component(raw) })
      if (!text.trim()) ctx.problem(`${what}: the reason is empty`)
      for (const k of rawKeys(raw, protocol, language)) ctx.problem(`${what}: shows the key ${k.key} (${k.path})`)
    }
    // Joins, is shown out by `command`, and gives what the client was told.
    const out = async (what, command) => {
      const report = { parseErrors: [], handlerErrors: [], announced: null }
      const guest = new client.constructor({ port: client.port, protocol, username: NAME, trace: null, report, log: () => {} })
      await guest.connect()
      await server.order(command)
      await ctx.until(() => guest.ended, 5000)
      const last = guest.texts.filter(t => /disconnect/.test(t.packet)).at(-1)
      await guest.quit().catch(() => {})
      for (const e of report.parseErrors) ctx.problem(`${what}: a packet the client cannot read: ${e.error ?? JSON.stringify(e)}`)
      check(what, last?.raw)
    }
    try {
      await out('kick', `kick ${NAME}`)
      await out('ban', `ban ${NAME}`)
      if (protocol >= 776) ctx.advise('no raw login client for this version: the login of a banned player was not tried')
      else {
        const lib = clientLibrary(protocol)
        const login = await loginAt({ port: client.port, version: lib.version, announce: lib.derived ? lib.announce : null, username: NAME })
        check('login while banned', login.kicked)
      }
    } finally {
      await server.ask(`pardon ${NAME}`)
    }
    return { summary: shown.map(s => `${s.what}: ${s.text}`).join(' | '), shown }
  }
}
