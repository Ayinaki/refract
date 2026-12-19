#!/usr/bin/env node
// A stand-in for the Refract proxy that takes the same command line and copies bytes both ways
// without translating anything. It lets `e2e` be tested before the real proxy exists, against a
// backend that already speaks the client's version. It ignores the config file's forwarding
// settings, so it cannot reach a Calcite with Velocity forwarding on.

import net from 'node:net'
import fs from 'node:fs'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { listen: { type: 'string' }, backend: { type: 'string' }, config: { type: 'string' } } })
const split = (a) => { const i = a.lastIndexOf(':'); return { host: a.slice(0, i), port: Number(a.slice(i + 1)) } }
if (!values.listen || !values.backend) {
  process.stderr.write('usage: passthrough-proxy --listen <host:port> --backend <host:port> [--config <file>]\n')
  process.exit(2)
}
if (values.config && !fs.existsSync(values.config)) {
  process.stderr.write(`no config file at ${values.config}\n`)
  process.exit(2)
}
const listen = split(values.listen)
const backend = split(values.backend)
const server = net.createServer((client) => {
  const up = net.connect(backend)
  client.pipe(up)
  up.pipe(client)
  const close = () => { client.destroy(); up.destroy() }
  client.on('error', close)
  up.on('error', close)
  client.on('close', close)
  up.on('close', close)
})
server.listen(listen.port, listen.host, () => process.stdout.write(`passthrough proxy listening on ${values.listen}, backend ${values.backend}\n`))
const stop = () => server.close(() => process.exit(0))
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
