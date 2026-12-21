// The recipe: what the plugin fetches and how it makes the packs from it, as bytes built into the
// engine. engine/textures/recipe.calx reads it and has the same layout in its comment.

class Bytes {
  parts = []
  raw (bytes) { this.parts.push(Buffer.from(bytes)); return this }
  varint (n) {
    const out = []
    for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128)
    return this.raw([...out, n])
  }

  text (s) { const b = Buffer.from(s, 'utf8'); return this.varint(b.length).raw(b) }
  u32 (n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return this.raw(b) }
  done () { return Buffer.concat(this.parts) }
}

/** What a file of a pack is made of. The numbers are those of `Make` in recipe.calx. */
export const copy = texture => ({ kind: 1, texture })
export const tint = (texture, color) => ({ kind: 2, texture, color })
export const cut = (texture, quarters, json) => ({ kind: 3, texture, quarters, json })

const textOf = json => JSON.stringify(json) + '\n'

/** One pack's part of the recipe. `files` is {path: JSON or copy(), tint(), cut()}. */
function pack ({ protocol, files }, texts, textures) {
  const out = new Bytes()
  const text = s => { if (!texts.has(s)) texts.set(s, texts.size); return texts.get(s) }
  const paths = Object.keys(files).sort()
  out.varint(protocol).varint(paths.length)
  for (const path of paths) {
    const f = files[path]
    out.text(path)
    if (![1, 2, 3].includes(f.kind)) { out.raw([0]).varint(text(textOf(f))); continue }
    const at = textures.indexOf(f.texture)
    if (at < 0) throw new Error(`${path}: jar.json has no ${f.texture}; run build.js without --check`)
    out.raw([f.kind]).varint(at)
    if (f.kind === 2) out.raw([f.color >> 16, (f.color >> 8) & 255, f.color & 255])
    if (f.kind === 3) {
      const s = textOf(f.json)
      if (s.split('"elements":[]').length !== 2) throw new Error(`${path}: a cut-out model needs one empty "elements"`)
      out.raw([f.quarters]).varint(text(s))
    }
  }
  return out.done()
}

export function recipe (jar, packs) {
  const texts = new Map()
  const bodies = packs.map(p => pack(p, texts, jar.files.map(f => f.name)))
  const out = new Bytes().raw('RFTX').raw([1]).text(jar.version).text(jar.url)
  out.varint(jar.parts.length)
  for (const p of jar.parts) out.varint(p.from).varint(p.to - p.from).varint(p.files).raw(Buffer.from(p.sha256, 'hex'))
  out.varint(jar.files.length)
  for (const f of jar.files) out.varint(f.from).varint(f.packed).varint(f.size).u32(f.crc).raw([f.method])
  out.varint(texts.size)
  for (const s of texts.keys()) out.text(s)
  out.varint(bodies.length)
  for (const b of bodies) out.varint(b.length).raw(b)
  return out.done()
}

/** The textures of `packs`, each once. */
export const texturesOf = packs => [...new Set(packs.flatMap(p => Object.values(p.files)).filter(f => f.texture).map(f => f.texture))]
