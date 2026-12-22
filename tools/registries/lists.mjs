// The files of data/registries: one for each kind, with the first version's whole list and then what each version
// changed in the one before.
//
//   = 107 1.9
//   at 198 put end_rod:0,1,2,3,4,5 chorus_plant:0
//   at 210 drop 1 put frosted_ice:0,1,2,3 ~36
//
// `at` is a number of the list as the lines before it left it; `~36` is 36 numbers with nothing.
import fs from 'node:fs'

export const KINDS = ['block', 'item', 'entity_type', 'object_type', 'particle', 'sound', 'effect', 'enchantment', 'biome']
const HEAD = kind => `# What each version of the game calls its ${kind.replace('_', ' ')}s, by number, as the game itself says.
# Written by tools/registries/collect.mjs, which has the format. Do not edit.
`

/** The fewest steps from `a` to `b`: a list of [where in `a`, how many of `a` go, what comes]. */
function changes (a, b) {
  const steps = []
  let i = 0, j = 0
  const where = new Map(b.map((x, k) => [x, k]))
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue }
    // The nearest place where both go on alike.
    let best = null
    for (let k = i; k < a.length && (!best || k - i < best[2]); k++) {
      const at = a[k] === undefined ? -1 : where.get(a[k]) ?? -1
      if (at >= j && (!best || k - i + at - j < best[2])) best = [k, at, k - i + at - j]
    }
    const [k, at] = best ?? [a.length, b.length]
    steps.push([i, k - i, b.slice(j, at)])
    i = k; j = at
  }
  return steps
}

const words = names => {
  const out = []
  for (let i = 0; i < names.length;) {
    let n = 0
    while (i + n < names.length && names[i + n] === undefined) n++
    out.push(n ? `~${n}` : names[i])
    i += n || 1
  }
  return out
}

export function write (kind, versions) {
  let text = HEAD(kind), before = []
  for (const [protocol, version, sparse] of versions) {
    const list = Array.from(sparse)
    text += `= ${protocol} ${version}\n`
    let moved = 0
    for (const [at, gone, come] of changes(before, list)) {
      const line = [`at ${at + moved}`, gone ? `drop ${gone}` : '', come.length ? 'put' : ''].filter(Boolean).join(' ')
      let row = line
      for (const w of words(come)) {
        if (row.length + w.length > 140) { text += row + '\n'; row = ' ' }
        row += ' ' + w
      }
      text += row + '\n'
      moved += come.length - gone
    }
    before = list
  }
  return text
}

/** What `write` wrote: for each protocol its version and its list. */
export function parse (text) {
  const out = new Map()
  let list = [], at = 0
  const put = names => {
    for (const w of names) {
      const some = w[0] === '~' ? Array(Number(w.slice(1))).fill(undefined) : [w]
      list.splice(at, 0, ...some)
      at += some.length
    }
  }
  for (const line of text.split('\n')) {
    if (!line || line[0] === '#') continue
    const w = line.trim().split(' ')
    if (w[0] === '=') {
      list = [...list]
      out.set(Number(w[1]), { version: w[2], list })
    } else if (line[0] === ' ') {
      put(w)
    } else {
      at = Number(w[1])
      const drop = w[2] === 'drop'
      if (drop) list.splice(at, Number(w[3]))
      put(w.slice(drop ? 5 : 3))
    }
  }
  return out
}

export const load = kind => parse(fs.readFileSync(new URL(`../../data/registries/${kind}.txt`, import.meta.url), 'utf8'))
