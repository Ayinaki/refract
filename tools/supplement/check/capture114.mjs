// Captures a vanilla 1.14.x server jar: runs it offline, logs in with a raw client that announces
// `--protocol`, plays a short scripted session and records every frame both ways.
//
//   node tools/supplement/check/capture114.mjs --jar <server.jar> --protocol 485 --schema 480 \
//        --port <free port> --out <dir> [--stay <ms>]
//
// `--schema` is the protocol whose packet tables the client writes with. minecraft-data has 480 and
// 490 but not 485, and 485 is the case this script exists for. The frames are written in the
// framing `tests/harness/bin/validate.js` reads (VarInt length, then the packet), one file per
// state and direction, with a summary.json of what was seen. Check them with validate.js against
// any version's tables:
//
//   node tests/harness/bin/validate.js --version 480 --state play --bound clientbound \
//        --input <dir>/play-clientbound.bin --summary
//
// What it sees is a sample: 62 of the 92 clientbound play packets and 17 of the 46 serverbound
// ones, for 1.14.2 (data/supplement/README.md lists the rest). Nothing it writes goes in the
// repository; `--out` belongs under the reference cache.
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'

const H = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tests', 'harness')
const imp = f => import(pathToFileURL(path.join(H, f)).href)
const { loadVersion } = await imp('lib/versions.js')
const { parsePacket, serializePacket } = await imp('lib/protocol.js')
const { encodeVarInt, readVarInt, framePacket } = await imp('lib/framing.js')
const { startProcess } = await imp('lib/proc.js')

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a, []))
const jar = path.resolve(args.jar)
const protocol = Number(args.protocol)
const schema = loadVersion(Number(args.schema))
const port = Number(args.port)
const out = path.resolve(args.out)
const stayMs = Number(args.stay ?? 30000)
fs.mkdirSync(out, { recursive: true })

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refract-114-'))
fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
fs.writeFileSync(path.join(dir, 'server.properties'), [
  'online-mode=false', `server-port=${port}`, 'server-ip=127.0.0.1', 'level-type=flat', 'level-seed=refract',
  'spawn-protection=0', 'view-distance=4', 'gamemode=creative', 'difficulty=peaceful', 'spawn-monsters=false',
  'generate-structures=false', 'enable-command-block=true', 'motd=refract-capture', 'max-tick-time=-1'
].join('\n') + '\n')

const log = []
let ready
const readyP = new Promise(r => { ready = r })
const server = startProcess('java', ['-Xmx1G', '-jar', jar, 'nogui'], {
  cwd: dir,
  logFile: path.join(out, 'server.log'),
  label: 'vanilla',
  onLine: l => { log.push(l); if (/Done \(/.test(l)) ready() }
})
const say = c => { server.child.stdin.write(c + '\n') }
const sleep = ms => new Promise(r => setTimeout(r, ms))

const rec = { login: [], play: [], serverbound: [], loginServerbound: [] }
const names = { clientbound: {}, serverbound: {} }
const results = { stop: null }

async function main () {
  await Promise.race([readyP, server.exited.then(() => { throw new Error('server exited before it was ready:\n' + log.slice(-15).join('\n')) }), sleep(120000).then(() => { throw new Error('server did not start in 120 s') })])
  console.log('server ready')
  const sock = net.connect(port, '127.0.0.1')
  await new Promise((res, rej) => { sock.once('connect', res); sock.once('error', rej) })
  let state = 'login'
  let threshold = -1
  let buf = Buffer.alloc(0)
  const entities = new Map()
  const cur = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  let playerName = 'RefractCap'
  let joined = false

  const send = (st, name, params) => {
    const payload = serializePacket(schema, st, 'toServer', name, params)
    if (st === 'play') rec.serverbound.push(payload); else rec.loginServerbound.push(payload)
    names.serverbound[name] = (names.serverbound[name] ?? 0) + 1
    let body = payload
    if (threshold >= 0) body = Buffer.concat([encodeVarInt(0), payload])
    sock.write(Buffer.concat([encodeVarInt(body.length), body]))
  }
  // handshake and login start
  {
    const payload = serializePacket(schema, 'handshaking', 'toServer', 'set_protocol', { protocolVersion: protocol, serverHost: '127.0.0.1', serverPort: port, nextState: 2 })
    sock.write(Buffer.concat([encodeVarInt(payload.length), payload]))
    send('login', 'login_start', { username: playerName })
  }

  const onPacket = payload => {
    const id = readVarInt(payload, 0).value
    if (state === 'login') {
      rec.login.push(payload)
      const p = parsePacket(schema, 'login', 'toClient', payload)
      names.clientbound['login:' + (p.name ?? id)] = (names.clientbound['login:' + (p.name ?? id)] ?? 0) + 1
      if (p.name === 'compress') threshold = p.data.threshold
      else if (p.name === 'success') { state = 'play'; results.uuid = p.data.uuid }
      else if (p.name === 'disconnect') { results.stop = 'login disconnect: ' + JSON.stringify(p.data); sock.destroy() }
      return
    }
    rec.play.push(payload)
    const p = parsePacket(schema, 'play', 'toClient', payload)
    const nm = p.name ?? `id${id}`; if (results.watch) results.watch.push(nm)
    names.clientbound[nm] = (names.clientbound[nm] ?? 0) + 1
    switch (p.name) {
      case 'keep_alive': send('play', 'keep_alive', { keepAliveId: p.data.keepAliveId }); break
      case 'login':
        joined = true
        send('play', 'settings', { locale: 'en_US', viewDistance: 4, chatFlags: 0, chatColors: true, skinParts: 127, mainHand: 1 })
        send('play', 'custom_payload', { channel: 'minecraft:brand', data: Buffer.from('\x07vanilla', 'latin1') })
        break
      case 'position': {
        // Flags mark the fields that are offsets from where the client stands.
        const d = p.data; const f = d.flags
        cur.x = (f & 1 ? cur.x : 0) + d.x; cur.y = (f & 2 ? cur.y : 0) + d.y; cur.z = (f & 4 ? cur.z : 0) + d.z
        cur.yaw = (f & 8 ? cur.yaw : 0) + d.yaw; cur.pitch = (f & 16 ? cur.pitch : 0) + d.pitch
        results.pos = { ...cur }
        send('play', 'teleport_confirm', { teleportId: d.teleportId })
        send('play', 'position_look', { ...cur, onGround: true })
        break
      }
      case 'spawn_entity_living': entities.set(p.data.entityId, p.data.type); results.lastLiving = p.data; break
      case 'open_window': results.openWindow = results.openWindow ?? p.data; results.windows = [...(results.windows ?? []), p.data]; break
      case 'trade_list': results.tradeList = p.data; break
      case 'disconnect': results.stop = 'play disconnect: ' + JSON.stringify(p.data); break
      default:
    }
  }

  sock.on('data', d => {
    buf = Buffer.concat([buf, d])
    for (;;) {
      const len = (() => { try { return readVarInt(buf, 0) } catch { return null } })()
      if (!len || buf.length < len.size + len.value) return
      let body = buf.subarray(len.size, len.size + len.value)
      buf = buf.subarray(len.size + len.value)
      if (threshold >= 0) {
        const dl = readVarInt(body, 0)
        body = dl.value === 0 ? body.subarray(dl.size) : zlib.inflateSync(body.subarray(dl.size))
      }
      onPacket(Buffer.from(body))
    }
  })
  sock.on('close', () => { results.closed = true })
  sock.on('error', e => { results.error = String(e) })

  // wait for join
  for (let i = 0; i < 100 && !joined; i++) await sleep(100)
  if (!joined) throw new Error('never reached play: ' + (results.stop ?? 'no login packet') + '\n' + log.slice(-10).join('\n'))
  await sleep(1500)
  const near = '@a'
  const cmds = [
    `time set 13000`, `weather rain`, `give ${playerName} diamond 3`,
    `give ${playerName} diamond_sword{Enchantments:[{id:"minecraft:sharpness",lvl:5}],display:{Name:'{"text":"Test"}',Lore:['{"text":"lore"}']}}`,
    `give ${playerName} written_book{title:"t",author:"a",pages:['{"text":"p1"}']}`,
    `give ${playerName} filled_map{map:1}`, `give ${playerName} firework_rocket{Fireworks:{Flight:1b,Explosions:[{Type:1,Colors:[I;16711680]}]}}`,
    `execute at ${playerName} run summon cow ~3 ~ ~`, `execute at ${playerName} run summon sheep ~-3 ~ ~ {NoAI:1b,Color:1}`,
    `execute at ${playerName} run summon armor_stand ~ ~ ~3 {CustomName:'{"text":"stand"}',ShowArms:1b}`,
    `execute at ${playerName} run summon item ~ ~1 ~-3 {Item:{id:"minecraft:diamond",Count:3b}}`,
    `execute at ${playerName} run summon experience_orb ~ ~ ~-2 {Value:5}`,
    `execute at ${playerName} run summon painting ~ ~1 ~6 {Motive:"kebab",Facing:2b}`,
    `execute at ${playerName} run summon creeper ~4 ~ ~4 {NoAI:1b}`, `execute at ${playerName} run summon pig ~-4 ~ ~4 {Saddle:1b}`,
    `execute at ${playerName} run summon villager ~2 ~ ~2 {NoAI:1b,VillagerData:{profession:"minecraft:farmer",level:2,type:"minecraft:plains"},Offers:{Recipes:[{buy:{id:"minecraft:wheat",Count:20b},sell:{id:"minecraft:emerald",Count:1b},maxUses:16,xp:2,priceMultiplier:0.05f},{buy:{id:"minecraft:emerald",Count:1b},buyB:{id:"minecraft:stick",Count:2b},sell:{id:"minecraft:bread",Count:6b,tag:{display:{Name:'{"text":"b"}'}}},maxUses:16,xp:1,uses:3,rewardExp:1b}]}}`,
    `execute at ${playerName} run summon wandering_trader ~-2 ~ ~2 {NoAI:1b}`,
    `execute at ${playerName} run setblock ~1 ~ ~-3 chest{Items:[{Slot:0b,id:"minecraft:emerald",Count:5b}]}`,
    `execute at ${playerName} run setblock ~2 ~ ~-3 oak_sign{Text1:'{"text":"refract"}',Text2:'{"text":"sign"}'}`,
    `execute at ${playerName} run setblock ~3 ~ ~-3 furnace{BurnTime:100s}`, `execute at ${playerName} run setblock ~4 ~ ~-3 spawner`,
    `execute at ${playerName} run setblock ~5 ~ ~-3 white_banner`, `execute at ${playerName} run setblock ~6 ~ ~-3 piston[facing=up]`,
    `execute at ${playerName} run fill ~-2 ~ ~-6 ~2 ~ ~-6 stone`, `execute at ${playerName} run setblock ~-3 ~ ~-3 jukebox`,
    `execute at ${playerName} run setblock ~-4 ~ ~-3 beacon`, `execute at ${playerName} run setblock ~-5 ~ ~-3 skeleton_skull`,
    `effect give ${playerName} speed 30 1`, `particle flame ~ ~ ~ 1 1 1 0 20`, `particle block stone ~ ~ ~ 1 1 1 0 20`,
    `playsound minecraft:entity.pig.ambient master ${near}`, `title ${near} title {"text":"hi"}`, `title ${near} actionbar {"text":"bar"}`,
    `bossbar add test "x"`, `bossbar set minecraft:test players ${near}`, `scoreboard objectives add t dummy`, `scoreboard objectives setdisplay sidebar t`,
    `scoreboard players set ${playerName} t 5`, `team add a`, `team join a ${playerName}`, `tellraw ${near} {"text":"x","color":"red"}`,
    `xp add ${playerName} 10 levels`, `worldborder set 100`, `setworldspawn 0 4 0`, `recipe give ${playerName} *`, `advancement grant ${playerName} everything`,
    `data merge entity @e[type=sheep,limit=1] {Color:3}`, `gamemode survival ${playerName}`, `effect give ${playerName} instant_damage 1 0`,
    `gamemode creative ${playerName}`, `execute at ${playerName} run tp ${playerName} ~ ~ ~5`, `kill @e[type=cow]`, `say hello`, `weather clear`, `data get entity @e[type=villager,limit=1]`, `data get entity @e[type=wandering_trader,limit=1]`
  ]
  for (const c of cmds) { say(c); await sleep(250) }
  await sleep(1500)

  // client side: chat, a tab completion, block digging, a window click, and the villagers' trades.
  send('play', 'chat', { message: 'hello from the capture' })
  send('play', 'tab_complete', { transactionId: 3, text: '/gamerule ' })
  send('play', 'entity_action', { entityId: 0, actionId: 'start_sneaking', jumpBoost: 0 })
  send('play', 'entity_action', { entityId: 0, actionId: 'stop_sneaking', jumpBoost: 0 })
  send('play', 'arm_animation', { hand: 0 })
  send('play', 'held_item_slot', { slotId: 2 })
  send('play', 'block_dig', { status: 0, location: { x: 0, y: 3, z: 0 }, face: 1 })
  send('play', 'block_dig', { status: 1, location: { x: 0, y: 3, z: 0 }, face: 1 })
  send('play', 'set_creative_slot', { slot: 36, item: { present: true, itemId: 1, itemCount: 5 } })
  send('play', 'window_click', { windowId: 0, slot: 36, mouseButton: 0, action: 1, mode: 0, item: { present: false } })
  send('play', 'query_block_nbt', { transactionId: 4, location: { x: 0, y: 3, z: 0 } })
  await sleep(500)
  // Entity type IDs of the villager and the wandering trader in 1.14.x's registry: 84 and 88.
  const villagerIds = [...entities].filter(([, t]) => t === 84 || t === 88).map(([id]) => id)
  results.villagerIds = villagerIds
  for (const id of villagerIds) {
    results.watch = []; send('play', 'use_entity', { target: id, mouse: 0, hand: 0 }); results.watchLog = results.watchLog ?? []
    await sleep(700); results.watchLog.push({ id, saw: results.watch.slice() })
    send('play', 'select_trade', { slot: 0 })
    await sleep(300)
    const w = results.windows?.[results.windows.length - 1]
    send('play', 'close_window', { windowId: w ? w.windowId : 1 })
    await sleep(500)
  }
  await sleep(Math.max(0, stayMs - 6000))
  send('play', 'chat', { message: '/list' })
  await sleep(1000)
  sock.end()
  await sleep(500)
}

function xlateFile (frames) {
  return Buffer.concat(frames.map(p => Buffer.concat([encodeVarInt(p.length), p])))
}

let failure = null
try { await main() } catch (e) { failure = e }
say('stop')
await Promise.race([server.exited, sleep(30000)])
await server.stop?.(1000)
fs.writeFileSync(path.join(out, 'login-clientbound.bin'), xlateFile(rec.login))
fs.writeFileSync(path.join(out, 'play-clientbound.bin'), xlateFile(rec.play))
fs.writeFileSync(path.join(out, 'play-serverbound.bin'), xlateFile(rec.serverbound))
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({
  jar: path.basename(path.dirname(jar)), protocol, schema: schema.protocol,
  counts: { loginClientbound: rec.login.length, playClientbound: rec.play.length, playServerbound: rec.serverbound.length },
  names, results: { ...results, tradeList: results.tradeList ?? null }
}, null, 1))
fs.rmSync(dir, { recursive: true, force: true })
if (failure) { console.error('FAILED', failure); process.exit(1) }
console.log('captured', rec.login.length, 'login and', rec.play.length, 'play clientbound frames,', rec.serverbound.length, 'serverbound; trade_list:', results.tradeList ? 'yes' : 'NO')
process.exit(0)
