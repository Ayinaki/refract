// What each block state is to the player in one version, as facts/BlockFacts.java read it from the
// game: what they bump into and aim at, how long it takes to dig, its sound and its light.
import fs from 'node:fs'
import path from 'node:path'

const KEYS = ['collision', 'outline', 'light', 'dims', 'solid', 'hard', 'moved', 'replaced', 'hides']

/** The blocks of `version` by name, each with `at(n)`: what its `n`th state is. */
export function factsOf (folder, version, jar) {
  const { blocks, shapes } = JSON.parse(fs.readFileSync(path.join(folder, `${version}.json`), 'utf8'))
  const tools = toolsOf(jar)
  return new Map(Object.entries(blocks).map(([name, b]) => {
    const kinds = b.states.map(([, values]) => {
      const one = Object.fromEntries(KEYS.map((k, i) => [k, values[i]]))
      return Object.freeze({ ...one, collision: shapes[one.collision], outline: shapes[one.outline], key: values.join() })
    })
    const each = b.states.flatMap(([count], i) => Array(count).fill(kinds[i]))
    return [name, { ...b, name, dug: b.dug?.split(' ') ?? tools.get(name) ?? [], count: each.length, at: n => each[n] }]
  }))
}

// The tools that dig a block faster: tags of the game's data from 1.17 on.
function toolsOf (jar) {
  const out = new Map()
  for (const tool of ['pickaxe', 'axe', 'shovel', 'hoe']) {
    for (const block of tagged(jar, `mineable/${tool}`)) out.set(block, [...out.get(block) ?? [], tool])
  }
  return out
}

/** The blocks in the block tag `name`, or none if the version has no such tag. */
export function tagged (jar, name) {
  const at = ['block', 'blocks'].map(f => `data/minecraft/tags/${f}/${name}.json`).find(p => jar.files.has(p))
  if (!at) return []
  return JSON.parse(jar.readPath(at)).values.flatMap(v => {
    const id = (v.id ?? v).replace('minecraft:', '')
    return id.startsWith('#') ? tagged(jar, id.slice(1).replace('minecraft:', '')) : [id]
  })
}

// How much of a block's space the boxes of `a` take that those of `b` leave free, 0 to 1.
function beyond (a, b) {
  const cuts = [0, 1, 2].map(i => [...new Set([...a, ...b].flatMap(box => [box[i], box[i + 3]]))].sort((x, y) => x - y))
  const holds = (boxes, p) => boxes.some(box => [0, 1, 2].every(i => box[i] < p[i] && p[i] < box[i + 3]))
  let sum = 0
  const mid = (list, i) => (list[i] + list[i + 1]) / 2
  for (let x = 0; x + 1 < cuts[0].length; x++) {
    for (let y = 0; y + 1 < cuts[1].length; y++) {
      for (let z = 0; z + 1 < cuts[2].length; z++) {
        const p = [mid(cuts[0], x), mid(cuts[1], y), mid(cuts[2], z)]
        if (holds(a, p) && !holds(b, p)) sum += (cuts[0][x + 1] - cuts[0][x]) * (cuts[1][y + 1] - cuts[1][y]) * (cuts[2][z + 1] - cuts[2][z])
      }
    }
  }
  return sum / 4096
}

const known = new Map()
/** [what of `real` is missing in `shown`, what `shown` has that `real` hasn't], in blocks. */
export function apart (real, shown) {
  if (real === shown) return [0, 0]
  if (!known.has(real)) known.set(real, new Map())
  const those = known.get(real)
  if (!those.has(shown)) those.set(shown, [beyond(real, shown), beyond(shown, real)])
  return those.get(shown)
}
