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

/** The text a component shows, with translations left as `<key>` and a picture as its fallback. Formatting codes are dropped. */
export function plainText (c) {
  if (c == null) return ''
  if (typeof c !== 'object') return String(c).replace(/§./g, '')
  if (Array.isArray(c)) return c.map(plainText).join('')
  const own = c.text ?? c[''] ?? (c.translate ? `<${c.translate}>` : c.sprite ? c.fallback ?? '' : '')
  return plainText(String(own)) + (c.extra ? plainText(c.extra) : '')
}

const COLORS = {
  black: '000000', dark_blue: '0000aa', dark_green: '00aa00', dark_aqua: '00aaaa', dark_red: 'aa0000', dark_purple: 'aa00aa', gold: 'ffaa00', gray: 'aaaaaa',
  dark_gray: '555555', blue: '5555ff', green: '55ff55', aqua: '55ffff', red: 'ff5555', light_purple: 'ff55ff', yellow: 'ffff55', white: 'ffffff'
}
const CODES = Object.fromEntries(Object.keys(COLORS).map((name, i) => [i.toString(16), name]))
const STYLES = { k: 'obfuscated', l: 'bold', m: 'strikethrough', n: 'underlined', o: 'italic' }
const channels = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))
const distance = (a, b) => channels(a).reduce((sum, v, i) => sum + (v - channels(b)[i]) ** 2, 0)
const named = color => color?.startsWith('#')
  ? Object.keys(COLORS).reduce((best, name) => distance(COLORS[name], color.slice(1)) < distance(COLORS[best], color.slice(1)) ? name : best)
  : color

/**
 * What the letters of a component look like where the client draws it after `base`, as `[{ look, text }]`. A string is
 * letters with codes, whose colors end the styles. With `sixteen` a color becomes the named one nearest to it.
 */
export function looks (c, base = {}, sixteen = false) {
  const out = []
  const letters = (text, look, inherited) => {
    let now = look
    for (const [part, code] of [...text.matchAll(/§(.)|[^§]+/g)].map(m => [m[0], m[1]])) {
      if (code == null) {
        const key = [now.color ?? 'plain', ...Object.values(STYLES).filter(s => now[s])].join(' ')
        if (out.at(-1)?.look === key) out.at(-1).text += part
        else out.push({ look: key, text: part })
      } else if (CODES[code]) now = { color: CODES[code] }
      else if (STYLES[code]) now = { ...now, [STYLES[code]]: true }
      else if (code === 'r') now = inherited
    }
  }
  const visit = (node, look) => {
    if (node == null) return
    // In a string of the client's own the reset takes away what it is drawn after as well.
    if (typeof node !== 'object') return letters(String(node), look, node === c ? {} : look)
    if (Array.isArray(node)) {
      const first = own(node[0], look)
      return node.forEach((n, i) => visit(n, i ? first : look))
    }
    const mine = own(node, look)
    visit(node.text ?? node[''] ?? (node.translate ? `<${node.translate}>` : node.sprite ? node.fallback ?? '' : ''), mine)
    for (const child of [node.extra ?? []].flat()) visit(child, mine)
  }
  const own = (node, look) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return look
    const mine = { ...look }
    if (node.color) mine.color = node.color === 'reset' ? undefined : sixteen ? named(node.color) : node.color.toLowerCase()
    for (const s of Object.values(STYLES)) if (node[s] != null) mine[s] = Boolean(node[s])
    return mine
  }
  visit(c, base)
  return out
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
