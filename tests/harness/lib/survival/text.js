// Text components as a client reads them, whatever carries them: legacy strings, JSON or NBT.
import { createRequire } from 'node:module'
import minecraftData from 'minecraft-data'
import { clientLibrary } from '../versions.js'

const nbt = createRequire(import.meta.url)('prismarine-nbt')

/** Turns a packet field into a plain component: a string, a list or an object. */
export function component (value) {
  if (value == null) return value
  if (typeof value === 'string') {
    if (!/^\s*[[{"]/.test(value)) return value
    try { return JSON.parse(value) } catch { return value }
  }
  if (value.type && 'value' in value && typeof value.type === 'string') return nbt.simplify(value)
  return value
}

/** The text a component shows, with translations left as `<key>`. Formatting codes are dropped. */
export function plainText (c) {
  if (c == null) return ''
  if (typeof c !== 'object') return String(c).replace(/§./g, '')
  if (Array.isArray(c)) return c.map(plainText).join('')
  const own = c.text ?? c[''] ?? (c.translate ? `<${c.translate}>` : '')
  return plainText(String(own)) + (c.extra ? plainText(c.extra) : '')
}

// At least two dots, no spaces, no capital except inside a segment: `entity.Zombie.name` counts,
// a sentence, a version number or a host name with one dot does not.
const KEY = /^[a-z_]+(?:\.[A-Za-z][\w/-]*){2,}$/

/**
 * Every translation key in `c` the client cannot show: a `translate` its language lacks, without
 * a fallback the client reads (1.19.4 and newer), or plain text that is itself a key.
 */
export function rawKeys (c, protocol, language) {
  const found = []
  const visit = (node, path) => {
    if (typeof node === 'string') {
      const word = node.replace(/§./g, '').trim()
      if (KEY.test(word)) found.push({ key: word, as: 'text', path })
      return
    }
    if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${path}[${i}]`))
    if (!node || typeof node !== 'object') return
    if (node.translate && language && !(node.translate in language) && !(node.fallback != null && protocol >= 762)) {
      found.push({ key: node.translate, as: 'translate', path: path + '.translate' })
    }
    for (const k of ['text', '', 'extra', 'with']) if (k in node) visit(node[k], `${path}.${k}`)
    const hover = node.hoverEvent ?? node.hover_event
    // The name in an entity's tooltip and a tooltip's own text are shown; IDs in it are not.
    if (hover?.action === 'show_text') visit(hover.contents ?? hover.value, path + '.hover')
    if (hover?.action === 'show_entity') visit(component(hover.contents?.name ?? hover.name), path + '.hover.name')
  }
  visit(component(c), '$')
  return found
}

/** The client's own language file, or null where minecraft-data has none. */
export function languageOf (protocol) {
  if (protocol >= 776) return null
  const table = minecraftData(clientLibrary(protocol).version)?.language
  return table && Object.keys(table).length ? table : null
}

const FIELDS = {
  chat: ['message'],
  system_chat: ['content'],
  profileless_chat: ['message', 'name', 'target'],
  player_chat: ['unsignedChatContent', 'unsignedContent', 'networkName', 'networkTargetName'],
  action_bar: ['text'],
  set_title_text: ['text'],
  set_title_subtitle: ['text'],
  title: ['text'],
  combat_event: ['message'],
  death_combat_event: ['message'],
  playerlist_header: ['header', 'footer'],
  kick_disconnect: ['reason'],
  disconnect: ['reason']
}

/** The components a packet shows the player, or none. */
export function shownText (name, data) {
  return (FIELDS[name] ?? []).filter(f => data[f] != null).map(f => ({ packet: name, field: f, raw: data[f] }))
}
