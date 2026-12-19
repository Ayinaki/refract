#!/usr/bin/env node
// Records real clientbound 26.4.1 packets from Calcite with Calcite's own protocol bot and writes
// them as fixtures. See docs/dev/TESTING.md, "capture".

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { cli, run, writeJson } from '../lib/cli.js'
import { startCalcite, removeDir } from '../lib/backend.js'
import { portsFor, taskFrom } from '../lib/ports.js'
import { waitForLine } from '../lib/proc.js'
import { calciteNames, convertRecord, ensureSessionBot, runSessionBot } from '../lib/capture.js'
import { fixturesRoot } from '../lib/paths.js'

const USAGE = `usage: node bin/capture.js (--task <name> | --slot <n>) [options]

Starts Calcite, puts a few entities and blocks near spawn, has Calcite's 26.4.1 protocol bot
join it (scenario "join": login, configuration, its view's chunks, a walk into the next chunk,
chat, a command), records every packet the server sends, and writes them in xlate framing:
tests/fixtures/<protocol>/capture/<state>-clientbound.bin, with capture.json beside them.

  --out <dir>          default tests/fixtures/<protocol>/capture
  --max-chunks <n>     keep the first n chunk packets (default 9)
  --view <n>           the bot's view distance (default 4)
  --calcite <exe>      default $REF/calcite-server/calcite/calcite[.exe]
  --keep-record        keep the bot's raw record next to the output (record.bin)`

// Console commands run as the server, at world spawn, before the bot joins: entities and a block
// entity it will be sent with its chunks.
const BEFORE = [
  'forceload add -16 -16 15 15',
  'summon minecraft:cow ~3 ~ ~3',
  'summon minecraft:sheep ~-3 ~ ~3 {Color:14b}',
  'summon minecraft:armor_stand ~3 ~ ~-3 {CustomName:"refract",CustomNameVisible:1b}',
  'summon minecraft:item ~1 ~1 ~-2 {Item:{id:"minecraft:diamond",count:3}}',
  'summon minecraft:experience_orb ~-2 ~ ~-2 {Value:5}',
  'setblock ~4 ~ ~0 minecraft:chest[facing=west]',
  'setblock ~4 ~ ~1 minecraft:oak_sign[rotation=4]'
]

// While the bot plays: block updates, chat from the server, weather and time.
const DURING = [
  'setblock ~2 ~ ~ minecraft:stone',
  'fill ~-2 ~ ~5 ~2 ~ ~5 minecraft:oak_planks',
  'say refract capture',
  'weather rain',
  'time set 6000',
  'summon minecraft:chicken ~2 ~ ~2'
]

run(async () => {
  const { values } = cli(USAGE, {
    task: { type: 'string' },
    slot: { type: 'string' },
    out: { type: 'string' },
    'max-chunks': { type: 'string', default: '9' },
    view: { type: 'string', default: '4' },
    calcite: { type: 'string' },
    'keep-record': { type: 'boolean' }
  })
  const names = calciteNames()
  if (!names) throw new Error('cannot read $REF/calcite/src/protocol/ids.calx: set REF')
  const bot = ensureSessionBot()
  const ports = portsFor(taskFrom(values))
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-capture-'))
  const recordFile = path.join(work, 'record.bin')
  const backend = await startCalcite({ port: ports.backend, calcite: values.calcite, viewDistance: Number(values.view) })
  let result
  try {
    for (const c of BEFORE) backend.command(c)
    await new Promise(resolve => setTimeout(resolve, 1500))
    const botRun = runSessionBot({ exe: bot, port: ports.backend, view: Number(values.view), recordFile, logFile: path.join(work, 'bot.log') })
    try {
      await waitForLine(backend.proc, /Bot joined the game/, 30000, 'the bot joining')
      await new Promise(resolve => setTimeout(resolve, 2000))
      for (const c of DURING) {
        backend.command(c)
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    } catch (e) {
      process.stderr.write(`${e.message}\n`)
    }
    result = await botRun
  } finally {
    await backend.stop()
  }
  if (!result.record || result.record.length === 0) {
    process.stderr.write(`the bot recorded nothing (exit ${result.code}); its output:\n${result.lines.join('\n')}\n`)
    await removeDir(work)
    return 1
  }
  const protocol = names.protocol
  const outDir = values.out || path.join(fixturesRoot(), String(protocol), 'capture')
  fs.mkdirSync(outDir, { recursive: true })
  const { streams, manifest } = convertRecord(result.record, { names: names.names, maxChunks: Number(values['max-chunks']) })
  for (const [st, buf] of Object.entries(streams)) fs.writeFileSync(path.join(outDir, `${st}-clientbound.bin`), buf)
  if (values['keep-record']) fs.copyFileSync(recordFile, path.join(outDir, 'record.bin'))
  const counts = {}
  for (const p of manifest.packets) counts[`${p.state}/${p.name}`] = (counts[`${p.state}/${p.name}`] ?? 0) + 1
  writeJson(path.join(outDir, 'capture.json'), {
    protocol,
    server: 'Calcite 26.4.1 (the build in $REF/calcite-server), flat world, peaceful, view distance ' + values.view,
    client: "Calcite's rig protocol bot (src/rig/session.calx), scenario join",
    names: 'vanilla registry names from Calcite src/protocol/ids.calx, not minecraft-data names',
    consoleBefore: BEFORE,
    consoleDuring: DURING,
    botExit: result.code,
    droppedChunks: manifest.droppedChunks,
    marks: manifest.marks,
    counts,
    packets: manifest.packets
  })
  for (const [st, buf] of Object.entries(streams)) process.stderr.write(`${path.join(outDir, `${st}-clientbound.bin`)}: ${buf.length} bytes\n`)
  await removeDir(work)
  return result.code === 0 ? 0 : 1
})
