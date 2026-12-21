// Newer textures end to end: a server whose plugin fetches the textures and makes the packs, a file
// server that hands out its folder, and bots that answer the offer in every way a game does. It shows
// what reaches a client and what the server keeps. It can't show what a game draws.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startCalcite } from './backend.js'
import { portsFor } from './ports.js'
import { faultLines } from './survival/diagnostics.js'
import { MineflayerDriver } from './survival/driver-mineflayer.js'
import { ServerView } from './survival/server.js'
import { packsIn } from './texture-fetch.js'

const FACINGS = ['north', 'east', 'south', 'west']
const LITTER = FACINGS.flatMap(facing => [1, 2, 3, 4].map(amount => `leaf_litter[facing=${facing},segment_amount=${amount}]`))
const PLATES = ['heavy_weighted_pressure_plate', 'light_weighted_pressure_plate']

// [server block, 1.8.9 with the pack as id:damage, 1.16.5 with the pack, what lies under it]. Null
// stands for the usual look.
const SCENE = [
  ...LITTER.map((block, i) => [block, `${i < 14 ? 148 : 147}:${2 + i % 14}`, `${PLATES[i < 14 ? 0 : 1]}[power=${2 + i % 14}]`]),
  ['torchflower', '6:8', 'oak_sapling[stage=1]'],
  ['moss_block', '97:3', 'note_block[instrument=harp,note=1,powered=false]'],
  // The real things keep a look of their own.
  ['dead_bush', null, 'dead_bush', 'sand'],
  ['heavy_weighted_pressure_plate[power=7]', '148:1', 'heavy_weighted_pressure_plate[power=1]'],
  ['light_weighted_pressure_plate', '147:0', 'light_weighted_pressure_plate[power=0]'],
  ['oak_sapling[stage=1]', '6:0', 'oak_sapling[stage=0]'],
  ['infested_mossy_stone_bricks', '98:1', 'infested_mossy_stone_bricks'],
  ['note_block[note=1]', '25:0', 'note_block[instrument=harp,note=0,powered=false]'],
  ['stone', '1:0', 'stone']
]

// [item, its number in 26.4, 1.8.9 with the pack as id:damage, what it goes as up to 1.21.3 if that
// isn't its usual stand-in]. The numbers are the engine's own (engine/textures/looks.calx).
const ITEMS = [
  ['leaf_litter', 343, '97:1'],
  ['moss_block', 345, '97:3'],
  ['torchflower', 326, null],
  ['amethyst_shard', 1039, null],
  ['infested_cobblestone', 459, '4:0'],
  ['copper_nugget', 1482, null],
  ['dead_bush', 256, '32:0'],
  ['warden_spawn_egg', 1372, null, 'ghast_spawn_egg']
]

// The usual look of an item, with what tells a client that has the pack which model to draw.
function dressedItem ([item, id, old, other], protocol, usual) {
  if (protocol < 393) return old ?? usual
  if (usual === item) return usual
  const base = protocol < 769 && other ? other : usual
  return protocol < 768 ? `${base} ${14000000 + id}` : `${base} minecraft:${item}`
}

// The clients whose packs have blocks.
const WITH_BLOCKS = [47, 754]

// How a game answers. 1.8 to 1.16.5 send "accepted" when the player says yes, and "loaded" or
// "failed" once the download is done; "declined" can also come by itself.
const ANSWERS = {
  yes: { sends: async (reply, fetchPack) => { reply(3); await fetchPack(); reply(0) }, look: true },
  slow: { sends: async (reply, fetchPack) => { await sleep(1500); reply(3); await fetchPack(); await sleep(1500); reply(0) }, look: true },
  no: { sends: async reply => reply(1), look: false },
  failed: { sends: async reply => { reply(3); await sleep(300); reply(2) }, look: false },
  silent: { sends: async () => {}, look: false }
}

/** A file server on this machine only, for the folder that is `served.dir` when a game asks. */
export async function servePacks (served, port) {
  const requests = []
  const server = http.createServer((req, res) => {
    const file = path.join(served.dir ?? '', path.basename(req.url))
    requests.push(req.url)
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'content-type': 'application/zip', 'content-length': fs.statSync(file).size })
    fs.createReadStream(file).pipe(res)
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
  return { requests, stop: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }) }
}

function shown (client, pos) {
  const block = client.bot.world && client.bot.blockAt(client.toClient(pos))
  if (!block) return null
  if (client.protocol < 393) return `${block.type}:${block.metadata}`
  const properties = Object.entries(block.getProperties()).sort(([a], [b]) => a < b ? -1 : 1)
  return block.name + (properties.length ? `[${properties.map(([k, v]) => `${k}=${v}`).join(',')}]` : '')
}

function stackLook (client, slot) {
  const item = client.bot.inventory.slots[slot]
  if (!item) return null
  if (client.protocol < 393) return `${item.type}:${item.metadata}`
  const component = type => item.components?.find(c => c.type === type)?.data
  const model = item.nbt?.value?.CustomModelData?.value ?? component('custom_model_data') ?? component('item_model')
  return model === undefined ? item.name : `${item.name} ${model}`
}

async function until (check, ms) {
  for (const deadline = Date.now() + ms; ; await sleep(50)) {
    const value = await check()
    if (value || Date.now() > deadline) return value
  }
}

const place = i => ({ x: 2 + (i % 8) * 2, y: -60, z: 3 + Math.floor(i / 8) * 2 })
// Placed while the bots watch, so it comes as a block change and not in a chunk.
const LATER = { x: 2, y: -60, z: -3 }

// One bot from join to leave. `answer` is a key of ANSWERS, or null where no offer may come.
async function visit ({ server, port, protocol, answer, username, trace, log }) {
  const report = { answer: answer ?? 'none expected', problems: [], parseErrors: [], handlerErrors: [], offers: 0 }
  const client = new MineflayerDriver({ port, protocol, username, trace, report, log })
  const started = Date.now()
  const joined = client.connect(45000)
  const { wire } = client
  const times = {}
  wire.once('login', () => { times.login = Date.now() - started })
  wire.once('map_chunk', () => { times.chunk ??= Date.now() - started })
  wire.once('map_chunk_bulk', () => { times.chunk ??= Date.now() - started })
  wire.on(protocol < 765 ? 'resource_pack_send' : 'add_resource_pack', async offer => {
    report.offers++
    const reply = result => wire.write('resource_pack_receive', { hash: offer.hash, uuid: offer.uuid, result })
    if (!answer) {
      // The server's own, which Calcite sends before `login` and waits for.
      report.other = offer.url
      reply(3)
      reply(0)
      return
    }
    times.offer = Date.now() - started
    try {
      await ANSWERS[answer].sends(reply, async () => {
        const response = await fetch(offer.url)
        const bytes = Buffer.from(await response.arrayBuffer())
        const sha1 = crypto.createHash('sha1').update(bytes).digest('hex')
        report.pack = { status: response.status, bytes: bytes.length, sha1 }
        if (response.status !== 200 || sha1 !== offer.hash) report.problems.push(`the pack at ${offer.url} is not the one offered`)
      })
    } catch (e) {
      report.problems.push(`answering the offer: ${e.message}`)
    }
  })
  try {
    await joined
    times.spawn = Date.now() - started
    report.times = times
    if (answer && report.offers !== 1) report.problems.push(`${report.offers} offers, expected one`)
    if (!answer && report.offers !== (report.other ? 1 : 0)) report.problems.push(`${report.offers} offers`)
    await sleep(500)
    report.blocks = Object.fromEntries(SCENE.map(([block], i) => [block, shown(client, place(i))]))
    await server.order(`gamemode survival ${username}`)
    await server.order(`clear ${username}`)
    for (const [i, [item]] of ITEMS.entries()) await server.setSlot(36 + i, item, 3)
    await until(() => ITEMS.every((_, i) => client.bot.inventory.slots[36 + i]), 5000)
    report.items = Object.fromEntries(ITEMS.map(([item], i) => [item, stackLook(client, 36 + i)]))
    // Each stack up and down again with the mouse, three rows higher.
    for (const i of ITEMS.keys()) {
      await client.click(36 + i)
      await sleep(120)
      await client.click(9 + i)
      await sleep(120)
    }
    await sleep(400)
    const kept = await server.inventory()
    for (const [i, [item]] of ITEMS.entries()) {
      const got = kept[9 + i]
      if (got?.name !== item || got.count !== 3 || Object.keys(got.components).length) report.problems.push(`after a click the server has ${JSON.stringify(got)}, not 3 ${item}`)
    }
    report.moved = Object.fromEntries(ITEMS.map(([item], i) => [item, stackLook(client, 9 + i)]))
    client.alive()
    return { client, report }
  } catch (e) {
    report.problems.push(e.message)
    return { client, report }
  }
}

function expect (report, protocol, dressed, usual) {
  const at = protocol < 393 ? 1 : 2
  for (const row of SCENE) {
    const want = (dressed && WITH_BLOCKS.includes(protocol) && row[at]) || usual.blocks[row[0]]
    if (report.blocks?.[row[0]] !== want) report.problems.push(`${row[0]} shows as ${report.blocks?.[row[0]]}, expected ${want}`)
  }
  for (const row of ITEMS) {
    const [item] = row
    const want = dressed ? dressedItem(row, protocol, usual.items[item]) : usual.items[item]
    for (const when of ['items', 'moved']) {
      if (report[when]?.[item] !== want) report.problems.push(`${item} (${when}) shows as ${report[when]?.[item]}, expected ${want}`)
    }
  }
}

/** Runs one protocol: the usual look first, then every answer, then a server with its own pack. */
export async function runTextures ({ protocol, task, plugin, calcite, logDir, log }) {
  const ports = portsFor(task)
  fs.mkdirSync(logDir, { recursive: true })
  const served = {}
  const files = await servePacks(served, ports.spare[0])
  const url = `http://127.0.0.1:${ports.spare[0]}/`
  const report = { protocol, ok: false, runs: [] }
  const on = `debug = true\nnewer_textures_1_8 = true\nnewer_textures_url = "${url}"\n`
  const withServer = async (name, options, run) => {
    const backend = await startCalcite({ port: ports.backend, plugin, calcite, gamemode: 'creative', copyLogTo: path.join(logDir, `${name}.log`), ...options })
    served.dir = packsIn(backend.dir)
    try {
      const shared = new ServerView(backend, 'RefractBot')
      if (name !== 'off' && !await until(() => backend.proc.lines.some(l => /Newer textures are ready/.test(l)), 45000)) throw new Error('the plugin made no packs')
      const viewOf = username => Object.assign(new ServerView(backend, username), { ask: command => shared.ask(command) })
      // The scene is there before anyone joins, so it reaches them in chunks.
      await shared.order('forceload add 0 -16 31 15')
      // Or a sapling grows into a tree while the bots look around.
      await shared.order('gamerule minecraft:random_tick_speed 0')
      await sleep(1000)
      for (const [i, [block, , , ground]] of SCENE.entries()) {
        const p = place(i)
        if (ground) await shared.setBlock({ ...p, y: p.y - 1 }, ground)
        await shared.setBlock(p, block)
      }
      const visits = await run((answer, n) => visit({
        server: viewOf(`Refract${answer ?? name}${n ?? ''}`), port: ports.backend, protocol, answer,
        username: `Refract${answer ?? name}${n ?? ''}`, trace: path.join(logDir, `${name}-${answer ?? 'none'}.txt`), log
      }))
      await shared.setBlock(LATER, 'leaf_litter[facing=south,segment_amount=3]')
      await sleep(500)
      for (const { client, report: r } of visits) {
        if (client.ended) r.problems.push(client.ended)
        else r.later = shown(client, LATER)
        r.problems.push(...faultLines(backend.proc.lines, client.username), ...r.parseErrors.map(e => `parse error: ${JSON.stringify(e)}`), ...r.handlerErrors.map(e => `handler: ${JSON.stringify(e)}`))
        await client.quit()
        report.runs.push(r)
      }
      return visits.map(v => v.report)
    } finally {
      await backend.stop()
    }
  }
  try {
    // The usual look, on a server that lets Refract fetch and keep nothing.
    const [usual] = await withServer('off', { capabilities: '[plugins.refract]\ndeny = ["net_http", "files"]\n' }, async go => [await go(null)])
    if (usual.offers) usual.problems.push('an offer without packs')
    log(`${protocol}: usual look read, ${usual.problems.length} problems`)

    const answers = Object.keys(ANSWERS)
    const visits = await withServer('on', { pluginConfig: on }, go => Promise.all(answers.map(a => go(a))))
    const litter = SCENE[10][protocol < 393 ? 1 : 2]
    for (const [i, answer] of answers.entries()) {
      expect(visits[i], protocol, ANSWERS[answer].look, usual)
      const want = ANSWERS[answer].look && WITH_BLOCKS.includes(protocol) ? litter : usual.later
      if (visits[i].later !== want) visits[i].problems.push(`a later leaf litter shows as ${visits[i].later}, expected ${want}`)
    }

    // A server with a pack of its own: that one reaches the game, and nothing of Refract's.
    const own = `${url}own.zip`
    const [other] = await withServer('own', { pluginConfig: on, properties: { 'resource-pack': own, 'resource-pack-sha1': '0'.repeat(40) } }, async go => [await go(null)])
    if (other.other !== own || other.offers !== 1) other.problems.push(`${other.offers} offers, the last ${other.other}; expected only the server's own`)
    expect(other, protocol, false, usual)
  } finally {
    await files.stop()
  }
  report.requests = files.requests
  report.ok = report.runs.length === 7 && report.runs.every(r => r.problems.length === 0)
  return report
}
