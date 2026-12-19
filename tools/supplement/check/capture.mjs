// Captures real packets from a vanilla server. It starts the version's official server jar from
// the cache in offline mode on a free port, logs in with a small raw client, drives the server
// through console commands so that it sends as many kinds of packets as practical, and records
// every frame in both directions.
//
//   node check/capture.mjs <version> [--keep-world]
//
// Output: <cache>/<version>/capture.jsonl, one {dir, state, id, data} line per frame, where dir is
// "toClient" or "toServer" and data is the frame body in base64. Packet IDs come from the
// version's reports/packets.json, so the capture does not depend on protocol.json at all.
// Every serverbound frame the client writes to get through login, configuration and the
// commands is built by hand here from vanilla's layouts of a handful of simple packets (see the
// writers below). The probes at the end are the exception: they encode serverbound packets whose
// layouts changed with the version's own protocol.json, through minecraft-protocol's serializer,
// so that the server reads them. Vanilla drops the connection on a packet it cannot decode or
// one with bytes left over, so a probe the server takes without a kick is a checked layout.

import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { spawn } from 'node:child_process'
import { cacheDir, readJson, readReport, versionDataDir } from '../lib/common.mjs'
import { serializer } from './proto.mjs'

const version = process.argv[2]
if (!version) {
  console.error('usage: node check/capture.mjs <version> [--keep-world]')
  process.exit(2)
}
const keepWorld = process.argv.includes('--keep-world')
const PLAYER = 'Probe'

// ---- packet IDs from the report -----------------------------------------------------------

const report = readReport(version, 'packets.json')
const STATE_OF = { handshake: 'handshaking', status: 'status', login: 'login', configuration: 'configuration', play: 'play' }
const ids = {} // ids[state][bound][vanillaName] = id
const names = {} // names[state][bound][id] = vanillaName
for (const [rs, bounds] of Object.entries(report)) {
  const state = STATE_OF[rs]
  for (const [rb, packets] of Object.entries(bounds)) {
    const bound = rb === 'clientbound' ? 'toClient' : 'toServer'
    for (const [name, { protocol_id: id }] of Object.entries(packets)) {
      const short = name.replace(/^minecraft:/, '')
      ;((ids[state] ??= {})[bound] ??= {})[short] = id
      ;((names[state] ??= {})[bound] ??= {})[id] = short
    }
  }
}
const protocolVersion = readJson(path.join(versionDataDir(version), 'version.json')).version

// ---- wire primitives --------------------------------------------------------------------

function varint (n) {
  const out = []
  n >>>= 0
  do {
    let b = n & 0x7f
    n >>>= 7
    if (n) b |= 0x80
    out.push(b)
  } while (n)
  return Buffer.from(out)
}
function readVarint (buf, off) {
  let n = 0; let shift = 0; let b
  do {
    if (off >= buf.length) return null
    b = buf[off++]
    n |= (b & 0x7f) << shift
    shift += 7
  } while (b & 0x80)
  return { value: n, offset: off }
}
const str = (s) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]) }
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b }
const f32 = (n) => { const b = Buffer.alloc(4); b.writeFloatBE(n); return b }
const i64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(n)); return b }
function offlineUuid (name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest()
  h[6] = (h[6] & 0x0f) | 0x30
  h[8] = (h[8] & 0x3f) | 0x80
  return h
}

// ---- server -----------------------------------------------------------------------------

async function freePort () {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) })
      s.on('error', reject)
    })
    if (port !== 25565) return port
  }
}

const vdir = path.join(cacheDir(), version)
const runDir = path.join(vdir, 'run')
fs.mkdirSync(runDir, { recursive: true })
if (!keepWorld) fs.rmSync(path.join(runDir, 'world'), { recursive: true, force: true })
const port = await freePort()
fs.writeFileSync(path.join(runDir, 'eula.txt'), 'eula=true\n')
fs.writeFileSync(path.join(runDir, 'server.properties'), [
  // From 26.4 (778) the capture runs with compression, which login_finished turns on after
  // login_acknowledged (setup_compression and the options byte); before, it runs without.
  'online-mode=false', `server-port=${port}`, 'server-ip=127.0.0.1', `network-compression-threshold=${protocolVersion >= 778 ? 64 : -1}`,
  'view-distance=3', 'simulation-distance=3', 'spawn-protection=0', 'enable-command-block=true',
  'level-seed=refract', 'motd=capture', 'max-players=2', 'enable-rcon=false', 'enable-query=false',
  'sync-chunk-writes=false', 'pause-when-empty-seconds=-1',
  // A resource pack offer and a code of conduct make the configuration phase send those packets.
  'resource-pack=http://127.0.0.1:9/pack.zip', 'require-resource-pack=false', 'resource-pack-prompt="prompt"',
  'enable-code-of-conduct=true', 'white-list=false', 'enforce-whitelist=false', ''
].join('\n'))
fs.mkdirSync(path.join(runDir, 'codeofconduct'), { recursive: true })
fs.writeFileSync(path.join(runDir, 'codeofconduct', 'en_us.txt'), 'Be kind.\n')

const serverLog = fs.createWriteStream(path.join(vdir, 'capture-server.log'))
const server = spawn('java', ['-Xmx2G', '-jar', path.join(vdir, 'server.jar'), 'nogui'], { cwd: runDir, stdio: ['pipe', 'pipe', 'pipe'] })
let serverOut = ''
const outListeners = []
function onServerLine (line) {
  serverLog.write(line + '\n')
  for (const l of [...outListeners]) l(line)
}
server.stdout.on('data', (d) => {
  serverOut += d.toString()
  const lines = serverOut.split(/\r?\n/)
  serverOut = lines.pop()
  lines.forEach(onServerLine)
})
server.stderr.on('data', (d) => serverLog.write(d))
const serverExit = new Promise((resolve) => server.on('exit', resolve))
const waitLine = (re, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { outListeners.splice(outListeners.indexOf(l), 1); reject(new Error(`timed out waiting for ${re}`)) }, ms)
  const l = (line) => { if (re.test(line)) { clearTimeout(t); outListeners.splice(outListeners.indexOf(l), 1); resolve(line) } }
  outListeners.push(l)
})
const command = (c) => server.stdin.write(c + '\n')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function stopServer () {
  if (server.exitCode !== null) return
  command('stop')
  const t = setTimeout(() => server.kill(), 60000)
  await serverExit
  clearTimeout(t)
}
process.on('exit', () => { if (server.exitCode === null) server.kill() })

// ---- client -----------------------------------------------------------------------------

const out = fs.createWriteStream(path.join(vdir, 'capture.jsonl'))
let state = 'handshaking'
let sock
let closed = false
const seen = {}

function record (dir, st, id, data) {
  out.write(JSON.stringify({ dir, state: st, id, data: data.toString('base64') }) + '\n')
  const n = names[st]?.[dir]?.[id] ?? `0x${id.toString(16)}`
  seen[`${st} ${dir} ${n}`] = (seen[`${st} ${dir} ${n}`] ?? 0) + 1
}
function send (name, body = Buffer.alloc(0)) {
  const id = ids[state]?.toServer?.[name]
  if (id === undefined) throw new Error(`no serverbound ${state} packet ${name} in the report`)
  sendRaw(id, body)
}
function sendRaw (id, body) {
  record('toServer', state, id, body)
  const payload = Buffer.concat([varint(id), body])
  if (!closed) sock.write(frame(payload))
}

// A play packet encoded with the version's protocol.json, by its minecraft-data name. Returns
// false when the version has no such packet.
const protocol = readJson(path.join(versionDataDir(version), 'protocol.json'))
const playServerbound = new Set(Object.values(protocol.play.toServer.types.packet[1][0].type[1].mappings))
let playSerializer
function sendEncoded (name, params) {
  if (!playServerbound.has(name)) return false
  playSerializer ??= serializer(version, 'play', 'toServer')
  const buf = playSerializer.createPacketBuffer({ name, params })
  const id = readVarint(buf, 0)
  sendRaw(id.value, Buffer.from(buf.subarray(id.offset)))
  return true
}

// The compression threshold once compression is on, else -1. Frames then carry the uncompressed
// length (0 for a frame sent as is) and zlib data.
let compression = -1
let pendingThreshold = -1

function frame (payload) {
  if (compression < 0) return Buffer.concat([varint(payload.length), payload])
  const body = payload.length >= compression ? Buffer.concat([varint(payload.length), zlib.deflateSync(payload)]) : Buffer.concat([varint(0), payload])
  return Buffer.concat([varint(body.length), body])
}

let disconnectReason = null
let entityId = 0
// The probes' villager, and what the server answered them with.
let villagerType = -1
let villagerId = -1
const answers = new Set()
const SIGN = { x: 2, y: 100, z: 0 }
let inPlay
const playReached = new Promise((resolve) => { inPlay = resolve })

function onPacket (id, body) {
  const st = state
  record('toClient', st, id, body)
  const name = names[st]?.toClient?.[id]
  switch (`${st} ${name}`) {
    case 'login login_disconnect': case 'configuration disconnect': case 'play disconnect':
      disconnectReason = `${st} ${name}`
      break
    case 'login login_compression':
      throw new Error('the server enabled compression; network-compression-threshold=-1 was not honoured')
    case 'login setup_compression':
      pendingThreshold = readVarint(body, 0).value
      break
    case 'login apply_options':
      send('options_applied')
      break
    case 'login login_finished':
      send('login_acknowledged')
      state = 'configuration'
      // From 26.4 its last byte holds the options to turn on now: 2 is compression.
      if (protocolVersion >= 778 && (body[body.length - 1] & 2)) compression = pendingThreshold
      break
    case 'configuration select_known_packs':
      // An empty list makes the server send every registry entry in full.
      send('select_known_packs', varint(0))
      break
    case 'configuration resource_pack_push': case 'play resource_pack_push':
      // ServerboundResourcePackPacket: the pack's UUID (the first field of the push) and an
      // action, 1 being DECLINED.
      send('resource_pack', Buffer.concat([body.subarray(0, 16), varint(1)]))
      break
    case 'configuration code_of_conduct':
      send('accept_code_of_conduct')
      break
    case 'configuration finish_configuration':
      send('finish_configuration')
      state = 'play'
      break
    case 'configuration keep_alive': case 'play keep_alive':
      send('keep_alive', body)
      break
    case 'configuration ping': case 'play ping':
      send('pong', body)
      break
    case 'play login':
      entityId = body.readInt32BE(0)
      inPlay()
      break
    case 'play respawn':
      setTimeout(() => send('player_loaded'), 200)
      break
    case 'play player_combat_kill':
      // ServerboundClientCommandPacket, action 0 = PERFORM_RESPAWN.
      setTimeout(() => send('client_command', varint(0)), 200)
      break
    case 'play player_position': {
      // ClientboundPlayerPositionPacket: the teleport ID, then PositionMoveRotation (position,
      // motion as three doubles each, yaw and pitch) and the relative flags. From 26.3 (777)
      // ServerboundAcceptTeleportationPacket carries the position and rotation back as well.
      const { value: teleportId, offset } = readVarint(body, 0)
      const parts = [varint(teleportId)]
      if (protocolVersion >= 777) parts.push(body.subarray(offset, offset + 24), body.subarray(offset + 48, offset + 56))
      send('accept_teleportation', Buffer.concat(parts))
      break
    }
    case 'play add_entity': {
      // ClientboundAddEntityPacket: the entity ID, its UUID, then its type's ID.
      const id = readVarint(body, 0)
      if (readVarint(body, id.offset + 16).value === villagerType) villagerId = id.value
      break
    }
    case 'play open_sign_editor':
      // The probe's click on its sign: write the text back, from 26.3 (777) with the side last.
      answers.add(name)
      sendEncoded('update_sign', { location: SIGN, isFrontText: true, slot: 'front', text1: 'probe', text2: '', text3: '', text4: 'sign' })
      break
    case 'play merchant_offers': case 'play player_chat':
      answers.add(name)
      break
    case 'play chunk_batch_finished':
      send('chunk_batch_received', f32(64))
      break
    case 'play start_configuration':
      send('configuration_acknowledged')
      state = 'configuration'
      break
  }
}

function connect () {
  sock = net.connect(port, '127.0.0.1')
  let buf = Buffer.alloc(0)
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d])
    for (;;) {
      const len = readVarint(buf, 0)
      if (!len || buf.length < len.offset + len.value) break
      let packet = buf.subarray(len.offset, len.offset + len.value)
      buf = buf.subarray(len.offset + len.value)
      if (compression >= 0) {
        const size = readVarint(packet, 0)
        packet = size.value === 0 ? packet.subarray(size.offset) : zlib.inflateSync(packet.subarray(size.offset))
      }
      const id = readVarint(packet, 0)
      onPacket(id.value, Buffer.from(packet.subarray(id.offset)))
    }
  })
  const done = new Promise((resolve) => sock.on('close', () => { closed = true; resolve() }))
  sock.on('error', (e) => console.error('socket:', e.message))
  sock.on('connect', () => {
    send('intention', Buffer.concat([varint(protocolVersion), str('127.0.0.1'), u16(port), varint(2)]))
    state = 'login'
    send('hello', Buffer.concat([str(PLAYER), offlineUuid(PLAYER)]))
  })
  return done
}

// ---- the commands that make the server talk ------------------------------------------------

function commands () {
  const at = (c) => `execute as ${PLAYER} at @s run ${c}`
  const list = [
    `op ${PLAYER}`, `gamemode creative ${PLAYER}`, 'WAIT 2000',
    'difficulty hard', 'time set 13000', 'weather thunder',
    `give ${PLAYER} diamond_sword[enchantments={sharpness:5,unbreaking:3},custom_name='"Named"',lore=['"line"'],damage=10] 1`,
    `give ${PLAYER} written_book[written_book_content={title:"t",author:"a",pages:['"page"']}] 1`,
    `give ${PLAYER} writable_book[writable_book_content={pages:["page"]}] 1`,
    `give ${PLAYER} firework_rocket[fireworks={flight_duration:2,explosions:[{shape:"star",colors:[I;16711680],fade_colors:[I;255],has_trail:true,has_twinkle:true}]}] 3`,
    `give ${PLAYER} potion[potion_contents={potion:"minecraft:strength",custom_color:255,custom_effects:[{id:"minecraft:speed",amplifier:1,duration:200}]}] 1`,
    `give ${PLAYER} white_banner[banner_patterns=[{pattern:"minecraft:creeper",color:"red"}]] 1`,
    `give ${PLAYER} leather_chestplate[dyed_color=16711680,trim={material:"minecraft:gold",pattern:"minecraft:coast"}] 1`,
    `give ${PLAYER} player_head[profile={name:"${PLAYER}"}] 1`,
    `give ${PLAYER} crossbow[charged_projectiles=[{id:"minecraft:arrow",count:1}]] 1`,
    `give ${PLAYER} bundle[bundle_contents=[{id:"minecraft:stone",count:4}]] 1`,
    `give ${PLAYER} shield[base_color="blue"] 1`, `give ${PLAYER} filled_map[map_id=0] 1`,
    `give ${PLAYER} compass[lodestone_tracker={target:{pos:[I;0,64,0],dimension:"minecraft:overworld"},tracked:false}] 1`,
    `give ${PLAYER} suspicious_stew[suspicious_stew_effects=[{id:"minecraft:night_vision",duration:100}]] 1`,
    `give ${PLAYER} goat_horn[instrument="minecraft:ponder_goat_horn"] 1`,
    // Components whose values are registry holders, by reference and inline, and damage_type.
    `give ${PLAYER} stick[instrument="minecraft:sing_goat_horn",jukebox_playable="minecraft:cat",provides_trim_material="minecraft:iron",damage_type="minecraft:arrow"] 1`,
    `give ${PLAYER} stick[instrument={sound_event:"minecraft:item.goat_horn.sound.0",use_duration:5,range:32,description:"probe"}] 1`,
    // From 26.3 (777) a trim material names its palette.
    `give ${PLAYER} stick[provides_trim_material={asset_name:"probe",${protocolVersion >= 777 ? 'palette_id:"minecraft:iron",' : ''}description:"probe"}] 1`,
    `give ${PLAYER} decorated_pot[pot_decorations=["minecraft:brick","minecraft:angler_pottery_sherd","minecraft:brick","minecraft:brick"]] 1`,
    `give ${PLAYER} stone[can_place_on=[{blocks:"minecraft:dirt"}],can_break=[{blocks:"#minecraft:logs"}],rarity="epic",enchantment_glint_override=true,max_stack_size=16,attribute_modifiers=[{type:"minecraft:armor",id:"probe",amount:2,operation:"add_value",slot:"head"}]] 1`,
    `give ${PLAYER} apple[food={nutrition:2,saturation:1,can_always_eat:true},consumable={consume_seconds:1,animation:"eat",on_consume_effects:[{type:"minecraft:apply_effects",effects:[{id:"minecraft:speed",duration:20}]}]},use_cooldown={seconds:2},tooltip_display={hide_tooltip:false,hidden_components:["minecraft:food"]}] 1`,
    `give ${PLAYER} diamond_pickaxe[tool={rules:[{blocks:"#minecraft:logs",speed:4,correct_for_drops:true}],default_mining_speed:1,damage_per_block:1},repairable={items:"minecraft:diamond"},equippable={slot:"head",equip_sound:"minecraft:item.armor.equip_iron"}] 1`,
    `give ${PLAYER} chest[container=[{slot:0,item:{id:"minecraft:diamond",count:2}}]] 1`,
    `give ${PLAYER} enchanted_book[stored_enchantments={mending:1}] 1`,
    `give ${PLAYER} tropical_fish_bucket[bucket_entity_data={id:"minecraft:tropical_fish"}] 1`,
    `give ${PLAYER} oak_sign[block_entity_data={id:"minecraft:sign",front_text:{messages:['"a"','"b"','"c"','"d"']}}] 1`,
    `give ${PLAYER} bow 1`, `give ${PLAYER} arrow 64`, `give ${PLAYER} elytra 1`, `give ${PLAYER} trident 1`,
    `item replace entity ${PLAYER} armor.head with diamond_helmet`,
    `title ${PLAYER} times 10 40 10`, `title ${PLAYER} title {"text":"T","color":"red","bold":true}`,
    `title ${PLAYER} subtitle "sub"`, `title ${PLAYER} actionbar {"translate":"chat.type.text","with":["a","b"]}`,
    `title ${PLAYER} clear`, `title ${PLAYER} reset`,
    `tellraw ${PLAYER} {"text":"hover","hover_event":{"action":"show_item","id":"minecraft:stone","count":2},"click_event":{"action":"run_command","command":"/say hi"},"extra":[{"score":{"name":"*","objective":"o"}},{"keybind":"key.jump"}]}`,
    'say capture', `msg ${PLAYER} private`,
    'bossbar add probe "Probe"', `bossbar set probe players ${PLAYER}`, 'bossbar set probe value 50',
    'bossbar set probe color red', 'bossbar set probe style notched_10', 'bossbar set probe name "Renamed"',
    'bossbar remove probe',
    'scoreboard objectives add o dummy "Objective"', 'scoreboard objectives setdisplay sidebar o',
    'scoreboard objectives setdisplay list o', `scoreboard players set ${PLAYER} o 5`,
    'scoreboard objectives modify o numberformat styled {"color":"red"}',
    `scoreboard players display name ${PLAYER} o "Shown"`, `scoreboard players reset ${PLAYER} o`,
    'scoreboard objectives remove o',
    'team add t "Team"', 'team modify t color red', 'team modify t prefix "["', 'team modify t suffix "]"',
    'team modify t nametagVisibility hideForOtherTeams', 'team modify t collisionRule never',
    'team modify t friendlyFire false', 'team modify t seeFriendlyInvisibles true', `team join t ${PLAYER}`,
    `team leave ${PLAYER}`, 'team remove t',
    'worldborder center 0 0', 'worldborder set 1000', 'worldborder set 900 5', 'worldborder warning distance 10',
    'worldborder warning time 5', 'worldborder damage amount 1', 'worldborder damage buffer 2',
    `xp add ${PLAYER} 100 points`, `xp add ${PLAYER} 3 levels`,
    `effect give ${PLAYER} minecraft:speed 30 1`, `effect clear ${PLAYER} minecraft:speed`,
    `recipe give ${PLAYER} *`, `recipe take ${PLAYER} minecraft:stick`,
    `advancement grant ${PLAYER} everything`, `advancement revoke ${PLAYER} everything`,
    `spawnpoint ${PLAYER} 0 100 0`, 'setworldspawn 0 100 0',
    `attribute ${PLAYER} minecraft:scale base set 1.5`, `attribute ${PLAYER} minecraft:max_health modifier add probe 4 add_value`,
    `damage ${PLAYER} 1 minecraft:generic`, `effect give ${PLAYER} minecraft:instant_health 1 5`,
    'tick rate 25', 'tick freeze', 'tick step 2', 'tick unfreeze', 'tick rate 20',
    `playsound minecraft:entity.pig.ambient master ${PLAYER}`, `stopsound ${PLAYER}`,
    `dialog show ${PLAYER} {type:"minecraft:notice",title:"Notice",body:{type:"minecraft:plain_message",contents:"body"}}`,
    `dialog clear ${PLAYER}`,
    `rotate ${PLAYER} 30 10`, at('tp ~ ~0.5 ~'),
    at('setblock ~2 ~ ~ oak_sign[rotation=4]{front_text:{messages:[\'"a"\',\'"b"\',\'"c"\',\'"d"\'],color:"red",has_glowing_text:true}}'),
    at('setblock ~2 ~ ~2 chest'), at('setblock ~2 ~1 ~2 stone'), at('fill ~-3 ~-1 ~-3 ~3 ~-1 ~3 glass'),
    at('setblock ~-2 ~ ~ note_block'), at('setblock ~-2 ~ ~2 bell'), at('setblock ~-2 ~ ~-2 beacon'),
    at('setblock ~3 ~ ~-3 spawner{SpawnData:{entity:{id:"minecraft:zombie"}}}'),
    at('setblock ~-3 ~ ~3 lectern'), at('setblock ~4 ~ ~4 campfire'), at('setblock ~-4 ~ ~-4 jukebox'),
    at('setblock ~5 ~ ~5 end_gateway'), at('setblock ~-5 ~ ~5 trial_spawner'), at('setblock ~5 ~ ~-5 vault'),
    at('setblock ~-5 ~ ~-5 decorated_pot'), at('setblock ~6 ~ ~ creaking_heart'),
    at('summon tnt ~3 ~ ~3 {fuse:1}'), at('summon lightning_bolt ~5 ~ ~5'),
    at('summon experience_orb ~ ~1 ~2 {Value:5}'), at('summon item ~1 ~1 ~ {Item:{id:"minecraft:diamond",count:1}}'),
    at('summon area_effect_cloud ~ ~ ~4 {Particle:{type:"minecraft:dust",color:[1.0,0.0,0.0],scale:1.0}}'),
    at('summon falling_block ~ ~5 ~4 {BlockState:{Name:"minecraft:sand"}}'),
    at('summon painting ~ ~1 ~-4 {variant:"minecraft:kebab",facing:2}'),
    at('summon armor_stand ~2 ~ ~-2 {ShowArms:true,Pose:{Head:[10f,0f,0f]}}'),
    at('summon text_display ~ ~2 ~ {text:"text",background:0}'),
    at('summon block_display ~ ~2 ~ {block_state:{Name:"minecraft:stone"}}'),
    at('summon item_display ~ ~2 ~ {item:{id:"minecraft:stone",count:1}}'),
    at('summon interaction ~ ~ ~3'), at('summon marker ~ ~ ~'),
    at('summon pig ~2 ~ ~ {Passengers:[{id:"minecraft:chicken"}]}'),
    at('summon villager ~-2 ~ ~ {VillagerData:{profession:"minecraft:farmer",level:2,type:"minecraft:plains"}}'),
    at('summon wolf ~ ~ ~2 {Owner:[I;0,0,0,1],CollarColor:3b}'),
    at('summon cat ~1 ~ ~2'), at('summon frog ~-1 ~ ~2'), at('summon sniffer ~3 ~ ~1'), at('summon armadillo ~3 ~ ~2'),
    at('summon copper_golem ~2 ~ ~3'), at('summon mannequin ~-3 ~ ~1'),
    `particle minecraft:flame ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:dust{color:[1.0,0.0,0.0],scale:1.0} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:dust_color_transition{from_color:[1.0,0.0,0.0],to_color:[0.0,0.0,1.0],scale:1.0} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:block{block_state:"minecraft:stone"} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:item{item:"minecraft:stone"} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:entity_effect{color:[1.0,0.0,0.0,1.0]} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:vibration{destination:{type:"minecraft:block",pos:[0,64,0]},arrival_in_ticks:10} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:trail{target:[0.0,64.0,0.0],color:255,duration:10} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:sculk_charge{roll:1.0} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:shriek{delay:1} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:dragon_breath{power:1.0} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
    `particle minecraft:effect{color:[1.0,0.0,0.0],power:1.0} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`
  ]
  // What later versions added, so that their packets and component codecs are on the wire too.
  if (protocolVersion >= 776) {
    list.push(
      `give ${PLAYER} stick[sulfur_cube_content={id:"minecraft:stone",count:2}] 1`,
      `particle minecraft:geyser{water_blocks:3} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
      `particle minecraft:geyser_plume{water_blocks:3} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
      `particle minecraft:geyser_base{water_blocks:3,burst_impulse_base:0.5f} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
      `particle minecraft:geyser_poof{water_blocks:3,burst_impulse_base:0.5f} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`
    )
  }
  if (protocolVersion >= 778) {
    list.push(
      `particle minecraft:current_down{radius:2.0f} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`,
      // dispense_behavior has no stream codec of its own, so the server sends its codec's network
      // NBT: a string for a registry entry, a list of compounds for an inline value.
      `give ${PLAYER} stick[dispense_behavior="minecraft:boat"] 1`,
      `give ${PLAYER} stick[dispense_behavior=[{type:"minecraft:drop_item"},{type:"minecraft:shoot_projectile",offset:[0.0,0.1,0.0],power:1.1,scale:0.7,uncertainty:6.0}]] 1`
    )
  }
  if (protocolVersion >= 777) {
    list.push(
      `give ${PLAYER} stick[compostable={layers:3},cooking_fuel={burn_time:100,speed_multiplier:1.5},brewing_fuel={uses:2,speed_multiplier:1.0},villager_food={nutrition:3}] 1`,
      `give ${PLAYER} stick[mob_visibility={targeting_entity_types:"minecraft:zombie",visibility:0.5},attack_animation={type:"whack",duration:5},interact_animation={type:"stab",duration:3}] 1`,
      `give ${PLAYER} stick[provides_pottery_pattern="minecraft:angler",waxed={},cushion/color="red",block_transformer="minecraft:axe"] 1`,
      `give ${PLAYER} oak_sign[sign_text_front={messages:["a","b","c","d"],color:"red",has_glowing_text:true},sign_text_back={messages:["e","f","g","h"]}] 1`,
      `give ${PLAYER} decorated_pot[pot_decorations={back:{id:"minecraft:brick"},front:{id:"minecraft:angler_pottery_sherd"}}] 1`,
      `give ${PLAYER} goat_horn[instrument="minecraft:sing_goat_horn"] 1`,
      `give ${PLAYER} diamond_chestplate[trim={material:"minecraft:amethyst",pattern:"minecraft:wild"}] 1`,
      `posteffect add ${PLAYER} minecraft:creeper`, `posteffect remove ${PLAYER} minecraft:creeper`,
      `swing ${PLAYER} mainhand whack 10`, `swing @e[type=zombie,limit=1,sort=nearest] offhand stab 5`,
      at('summon cushion ~ ~ ~-2 {color:"red"}')
    )
  }
  // Every entity type, particle type and effect the version's registries have, with defaults.
  const registries = readReport(version, 'registries.json')
  const entries = (key) => Object.entries(registries[key].entries).map(([n, { protocol_id: id }]) => ({ name: n.replace(/^minecraft:/, ''), id }))
  for (const e of entries('minecraft:entity_type')) {
    if (!['player', 'fishing_bobber', 'lightning_bolt'].includes(e.name)) list.push(at(`summon ${e.name} ~${(e.id % 9) - 4} ~ ~${Math.floor(e.id / 9) % 9 - 4} {NoAI:1b,Silent:1b}`))
  }
  for (const p of entries('minecraft:particle_type')) list.push(`particle minecraft:${p.name} ~ ~ ~ 0 0 0 0 1 force ${PLAYER}`)
  for (const e of entries('minecraft:mob_effect')) list.push(`effect give ${PLAYER} minecraft:${e.name} 5`)
  list.push(
    `kill @e[type=!player,limit=20,sort=nearest]`, at('summon zombie ~2 ~ ~2'), `damage @e[type=zombie,limit=1,sort=nearest] 2 minecraft:player_attack by ${PLAYER}`,
    `ride ${PLAYER} mount @e[type=minecart,limit=1,sort=nearest]`, `ride ${PLAYER} dismount`,
    at('tp @e[type=pig,limit=1,sort=nearest] ~12 ~ ~12'), at('rotate @s facing ~5 ~ ~5'),
    `item replace entity ${PLAYER} player.cursor with stone`, `item replace entity ${PLAYER} inventory.5 with dirt`,
    at('fillbiome ~-8 ~-8 ~-8 ~8 ~8 ~8 minecraft:desert'),
    at('setblock ~7 ~ ~ piston[facing=up]'), at('setblock ~7 ~ ~1 redstone_block'), at('setblock ~-7 ~ ~ note_block'), at('setblock ~-7 ~ ~1 redstone_block'),
    'reload', 'WAIT 3000',
    `gamemode survival ${PLAYER}`, at('summon zombie ~1 ~ ~1 {NoAI:1b}'),
    `damage ${PLAYER} 1 minecraft:mob_attack by @e[type=zombie,limit=1,sort=nearest]`, 'WAIT 1000',
    `kill ${PLAYER}`, 'WAIT 2000',
    `clear ${PLAYER}`, `gamemode spectator ${PLAYER}`, `spectate @e[type=zombie,limit=1,sort=nearest] ${PLAYER}`, 'WAIT 500',
    `execute as ${PLAYER} run spectate`, `gamemode creative ${PLAYER}`,
    `kill @e[type=!player]`, 'weather clear', at('tp ~48 ~ ~48'), 'WAIT 3000'
  )
  return list
}

// ---- probes ----------------------------------------------------------------------------------

// Serverbound packets encoded with protocol.json (see the top of the file), on a small stage: a
// sign to click and edit, a farmer to trade with, a structure block. Each that the version has is
// sent; the server must keep the connection, and the answers it sends are listed.
async function probes () {
  const registries = readReport(version, 'registries.json')
  villagerType = registries['minecraft:entity_type'].entries['minecraft:villager'].protocol_id
  for (const c of [
    `tp ${PLAYER} 0.5 100 0.5`, 'WAIT 3000',
    `gamemode creative ${PLAYER}`, `clear ${PLAYER}`, 'fill -3 99 -3 3 99 3 stone', 'fill -3 100 -3 3 103 3 air',
    `setblock ${SIGN.x} ${SIGN.y} ${SIGN.z} oak_sign`, 'setblock 0 100 2 structure_block[mode=save]',
    'summon villager 0.5 100 -1.5 {NoAI:1b,VillagerData:{profession:"minecraft:farmer",level:2,type:"minecraft:plains"}}'
  ]) {
    if (c.startsWith('WAIT ')) await sleep(Number(c.slice(5)))
    else command(c)
  }
  for (let i = 0; i < 50 && villagerId < 0; i++) await sleep(100)
  await sleep(500)
  const sent = []
  const probe = async (name, params) => {
    if (closed) return
    if (sendEncoded(name, params)) sent.push(name)
    await sleep(700)
    if (closed) throw new Error(`the server dropped the connection after the ${name} probe (${disconnectReason ?? 'no disconnect packet'})`)
  }
  // ServerboundUseItemOnPacket on the sign: the server answers with open_sign_editor, which the
  // client answers with update_sign.
  await probe('block_place', { hand: 'main_hand', location: SIGN, direction: 1, cursorX: 0.5, cursorY: 0.5, cursorZ: 0.5, insideBlock: false, worldBorderHit: false, sequence: 1 })
  await sleep(800)
  // ServerboundInteractPacket on the farmer: merchant_offers.
  if (villagerId >= 0) await probe('use_entity', { target: villagerId, hand: 'main_hand', location: { x: 0, y: 1, z: 0 }, sneaking: false })
  await probe('update_structure_block', {
    location: { x: 0, y: 100, z: 2 }, action: 0, mode: 0, name: 'probe', offset_x: 0, offset_y: 1, offset_z: 0,
    size_x: 2, size_y: 2, size_z: 2, mirror: 0, rotation: 0, metadata: '', integrity: 1, seed: 7, flags: 0
  })
  await probe('spectator_action', { spectateEntityId: villagerId >= 0 ? villagerId : 1 })
  await probe('punch', {})
  // An unsigned chat message, as an offline client without a chat session sends it; the server
  // sends it back as player_chat.
  await probe('chat_message', { message: 'probe chat', timestamp: BigInt(Date.now()), salt: 0n, signature: undefined, offset: 0, acknowledged: Buffer.alloc(3), checksum: 0 })
  await sleep(1000)
  if (closed) throw new Error(`the server dropped the connection after the probes (${disconnectReason ?? 'no disconnect packet'})`)
  console.log(`${version}: probes sent ${sent.join(', ')}; answers ${[...answers].sort().join(', ') || 'none'}`)
}

// ---- run ----------------------------------------------------------------------------------

try {
  await waitLine(/Done \(/, 300000)
  console.log(`${version}: server up on port ${port}`)
  const done = connect()
  await Promise.race([playReached, done, sleep(60000)])
  if (state !== 'play') throw new Error(`did not reach play (state ${state}, disconnect ${disconnectReason})`)
  send('player_loaded')
  await sleep(3000)
  // A few requests the server answers with a packet of its own.
  send('client_command', varint(1)) // REQUEST_STATS -> award_stats
  send('command_suggestion', Buffer.concat([varint(7), str('/give Probe minecraft:dia')]))
  send('ping_request', i64(1234567))
  if (protocolVersion >= 778) {
    // ServerboundSetGameRulePacket, which an op's game rule screen sends: one entry, keep_inventory
    // set to true. 26.4 names the rule by its key, 26.4.1 by its ID in the game_rule registry.
    // The console's gamerule query below shows whether the server read it.
    command(`op ${PLAYER}`)
    await sleep(500)
    const rule = protocolVersion >= 779
      ? varint(readReport(version, 'registries.json')['minecraft:game_rule'].entries['minecraft:keep_inventory'].protocol_id)
      : str('minecraft:keep_inventory')
    send('set_game_rule', Buffer.concat([varint(1), rule, str('true')]))
    await sleep(500)
    command('gamerule keep_inventory')
  }
  const list = commands()
  for (const c of list) {
    if (closed) break
    if (c.startsWith('WAIT ')) { await sleep(Number(c.slice(5))); continue }
    command(c)
    await sleep(60)
  }
  send('entity_tag_query', Buffer.concat([varint(8), varint(entityId)]))
  await sleep(4000)
  if (!closed) await probes()
  command(`transfer 127.0.0.1 1 ${PLAYER}`)
  await sleep(1000)
  command(`kick ${PLAYER} capture finished`)
  await Promise.race([done, sleep(5000)])
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
} finally {
  if (sock && !closed) sock.destroy()
  await stopServer()
  out.end()
  serverLog.end()
}
const total = Object.values(seen).reduce((a, b) => a + b, 0)
console.log(`${version}: ${total} frames, ${Object.keys(seen).length} distinct packets, disconnect: ${disconnectReason ?? 'none'}`)
fs.writeFileSync(path.join(vdir, 'capture-summary.json'), JSON.stringify(seen, null, 2) + '\n')
