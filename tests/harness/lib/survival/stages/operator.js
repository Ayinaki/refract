// A second player is made an operator, loses the rights, and joins as an operator. An operator gets
// the big tree of commands. The client must be able to read all of it, complete a command with it, and
// use one.
import { paths, registriesIn, unreadable } from '../command-tree.js'
import { listen, send } from '../player.js'
import { takePacks } from '../packs.js'
import { component, plainText } from '../text.js'

const NAME = 'RefractOp'
// 1.8 to 1.12.2 have no tree and ask the server for every word.
const TREE = 393

const commands = tree => paths(tree).filter(([words]) => !words.includes(' ')).length

class Guest {
  constructor (ctx) {
    const { client, protocol } = ctx
    this.ctx = ctx
    this.report = { parseErrors: [], handlerErrors: [], announced: null }
    this.client = new client.constructor({ port: client.port, protocol, username: NAME, trace: null, report: this.report, log: () => {} })
    this.registries = []
    this.trees = []
    this.answers = []
    listen(this.client, (name, data) => {
      this.registries.push(...registriesIn(name, data))
      if (name === 'declare_commands') this.trees.push(data)
      if (name === 'tab_complete') this.answers.push(data)
    })
  }

  /** Joins, and says yes to a pack as the player did: the world waits for the answer. */
  async join () {
    const joined = this.client.connect()
    if (this.ctx.options.packs) takePacks(this.client)
    await joined
  }

  until (ready, ms) {
    return this.ctx.until(() => {
      if (this.client.ended) throw new Error(`the operator lost the connection: ${this.client.ended}`)
      return ready()
    }, ms)
  }

  /** The tree with number `n`, from 0. */
  async tree (n, whose) {
    const tree = await this.until(() => this.trees[n], 5000)
    if (!tree) throw new Error(`${whose} gets no tree of commands`)
    const wrong = unreadable(this.ctx.protocol, tree, this.registries)
    if (wrong.length) this.ctx.problem(`${whose} can't read ${wrong.length} arguments: ${wrong.slice(0, 5).join('; ')}`, wrong)
    return tree
  }

  async complete (text, wanted) {
    const from = this.answers.length
    send(this.client, 'tab_complete', this.ctx.protocol < TREE ? { text, assumeCommand: false } : { transactionId: 7, text })
    const answer = await this.until(() => this.answers[from], 3000)
    const words = answer?.matches.map(m => typeof m === 'string' ? m : m.match) ?? []
    if (!words.includes(wanted)) this.ctx.problem(`"${text}" is not completed with ${wanted}: ${answer ? words.slice(0, 5).join(', ') || 'nothing' : 'no answer'}`)
    return words.length
  }

  /** Types a command and gives what the client is told. */
  async type (command) {
    const from = this.client.texts.length
    if (this.ctx.protocol >= 759) send(this.client, 'chat_command', { command, timestamp: BigInt(Date.now()), salt: 0n, argumentSignatures: [], signedPreview: false, messageCount: 0, acknowledged: Buffer.alloc(3), previousMessages: [], checksum: 0 })
    else send(this.client, 'chat', { message: `/${command}` })
    const answer = await this.until(() => this.client.texts[from], 3000)
    if (!answer) this.ctx.problem(`/${command} got no answer`)
    return answer ? plainText(component(answer.raw)) : ''
  }

  async leave () {
    await this.client.quit().catch(() => {})
    for (const e of [...this.report.parseErrors, ...this.report.handlerErrors]) this.ctx.problem(`client error: ${JSON.stringify(e)}`)
  }
}

export default {
  name: 'operator',
  timeoutMs: 60000,
  async run (ctx) {
    const { server, protocol } = ctx
    const old = protocol < TREE
    const use = async guest => {
      if (old) await guest.complete('/tim', '/time')
      const words = await guest.complete('/advancement grant @s only ', 'minecraft:adventure/adventuring_time')
      return `${words} advancements to complete with, /time says "${await guest.type('time set noon')}"`
    }
    let guest = new Guest(ctx)
    try {
      await guest.join()
      const short = old ? null : commands(await guest.tree(0, 'a player'))
      await server.order(`op ${NAME}`)
      const big = old ? null : commands(await guest.tree(1, 'a player made an operator'))
      if (big <= short && !old) ctx.problem(`an operator has ${big} commands, and a player ${short}`)
      const made = await use(guest)
      await server.order(`deop ${NAME}`)
      const left = old ? null : commands(await guest.tree(2, 'a player who is no operator any more'))
      if (left !== short) ctx.problem(`${left} commands are left, and a player has ${short}`)
      await guest.leave()

      await server.order(`op ${NAME}`)
      await ctx.idle(500)
      guest = new Guest(ctx)
      await guest.join()
      const joined = old ? null : commands(await guest.tree(0, 'a player who joins as an operator'))
      if (joined !== big) ctx.problem(`an operator who joins has ${joined} commands, and one made while playing ${big}`)
      await use(guest)
      // Long enough for a client to be shown out for what it was sent.
      await guest.until(() => false, 1000)
      return { summary: `${old ? '' : `${short} commands, and ${big} for an operator, `}${made}` }
    } finally {
      await server.ask(`deop ${NAME}`)
      await guest.leave()
    }
  }
}
