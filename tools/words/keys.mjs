// Makes engine/words/keys.txt: which translation keys of the newest version each client knows.
//
//   node tools/words/keys.mjs <folder with language files> [--report]
//
// The folder comes from fetch.mjs. Its files are Mojang's and stay out of the repository; what
// this writes holds only keys and protocol numbers. README.md explains the format.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROTOCOLS } from './protocols.mjs'
import { FAMILIES, RULES } from './rules.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const folder = process.argv[2]
if (!folder) {
  console.error('usage: node tools/words/keys.mjs <folder with language files> [--report]')
  process.exit(2)
}

const read = version => JSON.parse(fs.readFileSync(path.join(folder, `${version}.json`), 'utf8'))

// A protocol two releases share has only what both of them know, since the handshake doesn't say
// which of the two the client is.
const languages = PROTOCOLS.map(([protocol, first, last]) => {
  const a = read(first)
  if (!last) return { protocol, texts: new Map(Object.entries(a)) }
  const b = read(last)
  return { protocol, texts: new Map(Object.entries(b).filter(([k]) => k in a)) }
})
const newest = languages.at(-1)

const PLACEHOLDER = /%(?:(\d+)\$)?[\d.]*([A-Za-z%])/g

// Which arguments a text shows, in the order it numbers them.
function args (text) {
  let next = 0
  const seen = new Set()
  for (const [, at, kind] of text.matchAll(PLACEHOLDER)) if (kind !== '%') seen.add(at ? +at : ++next)
  return [...seen].sort((a, b) => a - b).join()
}

const numbers = list => list.split(',').filter(Boolean).map(Number)

// A text with every placeholder numbered, so that `%s %s` and `%1$s %2$s` are equal.
function canonical (text) {
  let next = 0
  return text.replace(PLACEHOLDER, (all, at, kind) => kind === '%' ? all : `%${at ?? ++next}`).trim()
}

for (const l of languages) {
  l.byText = new Map()
  for (const [key, text] of l.texts) {
    const c = canonical(text)
    if (!l.byText.has(c)) l.byText.set(c, [])
    l.byText.get(c).push(key)
  }
}

const words = key => new Set(key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
function likeness (a, b) {
  const x = words(a)
  let n = 0
  for (const w of words(b)) if (x.has(w)) n++
  return n
}

// The key an older client has the same text under, if its family allows that key for this one.
function renamed (key, index) {
  const { texts, byText } = languages[index]
  const family = FAMILIES.find(([mine]) => mine.test(key))
  if (!family) return null
  const allowed = family[1] ?? new RegExp(`^${key.match(family[0])[1]}\\.`)
  // The text changed over time under the same key, so the version nearest to the client's decides.
  for (const { texts: later } of languages.slice(index + 1)) {
    const text = later.get(key)
    if (text === undefined) continue
    const found = (byText.get(canonical(text)) ?? []).filter(k => k !== key && allowed.test(k) && args(texts.get(k)) === args(text))
    if (args(text) !== args(newest.texts.get(key)) || !found.length) continue
    found.sort((a, b) => rank(allowed, a) - rank(allowed, b) || likeness(key, b) - likeness(key, a) || a.length - b.length || (a < b ? -1 : 1))
    return found[0]
  }
  return null
}

// Where a key's family stands in the alternatives of `allowed`.
function rank (allowed, key) {
  return allowed.source.replace(/^\^\(\?:|\)\\\.$/g, '').split('|').indexOf(key.split('.')[0])
}

// What a client of languages[index] does with `key`: '' if it knows it, `=other` if it knows it
// by another name, with the arguments to give it if they differ, or null if it has nothing.
const problems = []
function known (key, index, newer) {
  const { protocol, texts } = languages[index]
  for (const [mine, from, to, other, order] of RULES) {
    if (mine !== key || protocol < from || protocol > to) continue
    if (other === null) return null
    if (!texts.has(other)) {
      problems.push(`${key}: ${protocol} has no ${other}`)
      return null
    }
    const wanted = numbers(args(texts.get(other)))
    const given = order ? order.length : Math.max(0, ...numbers(args(newest.texts.get(key))))
    if (wanted.some(n => n > given)) problems.push(`${key}: ${other} wants argument ${Math.max(...wanted)} in ${protocol}, the rule gives ${given}`)
    return '=' + other + (order ? `(${order.join('')})` : '')
  }
  if (texts.has(key) && args(texts.get(key)) === args(newest.texts.get(key))) return ''
  const other = renamed(key, index)
  if (other) return '=' + other
  // The text was reworded, but the client a little newer knew the thing by a key this one has too.
  const later = newer?.how?.match(/^=([^(]+)$/)
  return later && args(texts.get(later[1]) ?? '') === args(newest.texts.get(key)) && texts.has(later[1]) ? newer.how : null
}

const lines = []
const table = new Map()
for (const key of [...newest.texts.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))) {
  if (/[\s=\t]/.test(key)) {
    problems.push(`${JSON.stringify(key)}: a key the format can't hold`)
    continue
  }
  // From the newest down, so that an older client can be compared with the one after it.
  const ranges = []
  for (let i = languages.length - 1; i >= 0; i--) {
    const { protocol } = languages[i]
    const how = known(key, i, ranges[0])
    if (ranges[0]?.how === how) ranges[0].from = protocol
    else ranges.unshift({ from: protocol, to: protocol, how })
  }
  table.set(key, ranges)
  const parts = ranges.filter(r => r.how !== null).map(r => (r.to === newest.protocol ? `${r.from}-` : r.from === r.to ? `${r.from}` : `${r.from}-${r.to}`) + r.how)
  lines.push([key, ...parts].join(' '))
}
for (const [key] of RULES) if (!newest.texts.has(key)) problems.push(`a rule names ${key}, which the newest version doesn't have`)

if (process.argv.includes('--report')) {
  const by = new Map()
  for (const [key, ranges] of table) {
    for (const r of ranges) {
      if (r.how === '') continue
      const family = key.split('.')[0]
      if (!by.has(family)) by.set(family, [])
      by.get(family).push(`${key} ${r.from}-${r.to} ${r.how ?? 'LOST'}  ${JSON.stringify(newest.texts.get(key))}${r.how ? ' ' + JSON.stringify(languages.find(l => l.protocol === r.from).texts.get(r.how.slice(1).replace(/\(.*/, ''))) : ''}`)
    }
  }
  for (const [family, all] of by) console.log(`== ${family} ${all.length}\n${all.join('\n')}`)
}

const bytes = Buffer.from(lines.join('\n') + '\n')
const out = path.join(here, '../../engine/words')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'keys.txt'), bytes)
fs.writeFileSync(path.join(out, 'keys.calx'), `// GENERATED by tools/words/keys.mjs. Do not edit: change its rules and run it again
// (tools/words/README.md).
/// Which translation keys of the newest version each client knows. \`words.lookup\` reads it.
module words.keys

/// One key a line, sorted by byte: the key, then the protocols that know it.
pub const KEYS: [u8; ${bytes.length}] = embed("keys.txt")
`)
for (const p of problems) console.error(p)
console.log(`${lines.length} keys, ${bytes.length} bytes`)
if (problems.length) process.exitCode = 1
