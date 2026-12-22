// Counts what a program does: files read, packed files opened, JSON read, hashes, processes.
import fs from 'node:fs'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import child from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
const n = {}
const add = (k, bytes = 0) => { n[k] ??= [0, 0]; n[k][0]++; n[k][1] += bytes }
const wrap = (o, k, size = r => r?.length ?? 0) => { const was = o[k]; o[k] = function (...a) { const t = performance.now(); const r = was.apply(this, a); add(k, size(r, a)); (n[k][2] ??= 0); n[k][2] += performance.now() - t; return r } }
wrap(fs, 'readFileSync')
wrap(zlib, 'inflateRawSync')
wrap(zlib, 'inflateSync')
wrap(zlib, 'deflateRawSync')
wrap(crypto, 'createHash', () => 0)
wrap(child, 'execFileSync')
wrap(JSON, 'parse', (r, a) => a[0]?.length ?? 0)
wrap(JSON, 'stringify')
const get = globalThis.fetch
globalThis.fetch = async (...a) => { const t = performance.now(); const r = await get(...a); add('fetch'); (n.fetch[2] ??= 0); n.fetch[2] += performance.now() - t; return r }
syncBuiltinESMExports()
process.on('exit', () => { for (const [k, [times, bytes, ms]] of Object.entries(n)) console.log(`COUNT ${k}: ${times} times, ${bytes} bytes, ${Math.round(ms)} ms`); console.log('memory', process.resourceUsage().maxRSS) })
