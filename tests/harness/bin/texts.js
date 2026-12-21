// Sends every translation key of the newest version through the whole chain, as a chat message with
// two arguments, and checks that each client gets something its own language file has.
import { readFileSync } from 'node:fs'
import { loadVersion, PROTOCOLS, toProtocol } from '../lib/versions.js'
import { packetTable, parsePacket } from '../lib/protocol.js'
import { framePacket, splitFrames } from '../lib/framing.js'
import { translate } from '../lib/sweep.js'
import { component, languageOf, plainText, rawKeys, shownText } from '../lib/survival/text.js'

const [xlate, ...clients] = process.argv.slice(2)
if (!xlate) throw new Error('usage: texts.js path/to/xlate [clients ...]')
const keys = readFileSync(new URL('../../../engine/words/keys.txt', import.meta.url), 'utf8')
  .trim().split('\n').map(line => line.split(' ')[0])

// NBT: a string tag's body, and `{translate: key, with: [{text: "one"}, {text: "two"}]}`.
const name = s => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]) }
const string = (key, value) => Buffer.concat([Buffer.from([8]), name(key), name(value)])
const END = Buffer.from([0])
const message = key => Buffer.concat([
  Buffer.from([10]), string('translate', key),
  Buffer.from([9]), name('with'), Buffer.from([10, 0, 0, 0, 2]), string('text', 'one'), END, string('text', 'two'), END,
  END,
  END // Not the action bar.
])
// Steps from 1.21.5 up don't adapt texts yet: docs/dev/requests/legacy-texts.md.
const PENDING = p => p >= 770 && p <= 777
// Keys these versions have, by Mojang's own files, and minecraft-data's file lacks: it drops empty
// texts before 1.13, and its files for 1.21.3 and 1.21.4 are from before the last keys were added.
const UNLISTED = [
  [47, 340, /^potion\.potency\.0$/],
  [768, 769, /^commands\.drop\.no_loot_table\.entity$|^gui\.abuseReport\.reason\.i_want_to_report_them(\.description)?$/],
  [769, 769, /^item\.op_warning\.line[123]$/]
]
// minecraft-data has no file of these versions' own and gives the one of an earlier release. A key
// in the file of the release after them counts too.
const NEXT = { 401: 404, 480: 490, 485: 490 }
const unlisted = (key, protocol) => UNLISTED.some(([from, to, keys]) => protocol >= from && protocol <= to && keys.test(key))

const packet = packetTable(loadVersion(779), 'play', 'toClient').byName.get('system_chat')
const input = Buffer.concat(keys.map(key => framePacket(packet, message(key))))

for (const protocol of clients.length ? clients.map(toProtocol) : PROTOCOLS) {
  const language = languageOf(protocol) && { ...languageOf(NEXT[protocol] ?? protocol), ...languageOf(protocol) }
  if (PENDING(protocol)) {
    console.log(protocol, 'PENDING')
    continue
  }
  if (!language) {
    console.log(protocol, 'has no language file to check against')
    continue
  }
  const version = loadVersion(protocol)
  const frames = splitFrames(translate(xlate, protocol, input))
  if (frames.length !== keys.length) throw new Error(`${protocol}: expected ${keys.length} messages, got ${frames.length}`)
  const errors = []
  for (const [i, frame] of frames.entries()) {
    const r = parsePacket(version, 'play', 'toClient', frame.payload)
    const [text] = r.consumed ? shownText(r.name, r.data) : []
    if (!text) throw new Error(`${protocol} ${keys[i]}: ${r.error || `a ${r.name} without a text`}`)
    const c = component(text.raw)
    for (const raw of rawKeys(c, protocol, language)) {
      if (!unlisted(raw.key, protocol)) errors.push({ sent: keys[i], shows: raw.key })
    }
    if (!plainText(c)) errors.push({ sent: keys[i], shows: '' })
  }
  if (errors.length) {
    console.error(protocol, errors.length, JSON.stringify(errors.slice(0, 4)))
    process.exitCode = 1
  } else console.log(protocol, frames.length, 'PASS')
}
