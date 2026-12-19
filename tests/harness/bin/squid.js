#!/usr/bin/env node
// A flying-squid server (PrismarineJS, MIT): a small Minecraft server in Node that speaks the
// versions minecraft-protocol does. It stands in for a real server to prove the bot and e2e
// tools without Refract. Prints "ready <port>" when it listens; stops on SIGTERM, SIGINT or when
// standard input closes.

import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cli } from '../lib/cli.js'

const require = createRequire(import.meta.url)

const USAGE = `usage: node bin/squid.js --port <p> --version <game version> [--gamemode survival|creative]`

const { values } = cli(USAGE, {
  port: { type: 'string' },
  version: { type: 'string' },
  gamemode: { type: 'string', default: 'creative' }
})
if (!values.port || !values.version) {
  process.stderr.write(`${USAGE}\n`)
  process.exit(2)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-squid-'))
const mcServer = require('flying-squid')
const server = mcServer.createMCServer({
  motd: 'Refract harness self-test',
  port: Number(values.port),
  host: '127.0.0.1',
  'max-players': 10,
  'online-mode': false,
  logging: false,
  gameMode: values.gamemode === 'survival' ? 0 : 1,
  difficulty: 0,
  worldFolder: path.join(dir, 'world'),
  generation: { name: 'superflat', options: { worldHeight: 80 } },
  kickTimeout: 30000,
  plugins: {},
  modpe: false,
  'view-distance': 4,
  'player-list-text': { header: { text: 'refract' }, footer: { text: 'harness' } },
  'everybody-op': true,
  'max-entities': 100,
  version: values.version
})

const removeWorld = () => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} }
process.on('exit', removeWorld)

let done = false
const stop = () => {
  if (done) return
  done = true
  try { server.quit('stopping') } catch {}
  setTimeout(() => process.exit(0), 500)
}
server.on('listening', () => process.stdout.write(`ready ${values.port}\n`))
server.on('error', (e) => process.stderr.write(`squid error: ${e && e.stack ? e.stack : e}\n`))
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
process.stdin.on('end', stop)
process.stdin.resume()
