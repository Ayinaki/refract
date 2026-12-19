import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

/**
 * Extracts the regular files of a .tgz whose path `filter` accepts into `dest`, keeping their
 * paths. Enough tar for npm's package tarballs (ustar, with long names in the prefix field);
 * written here so the harness needs no `tar` program on Windows.
 */
export function extractTgz (file, dest, filter = () => true) {
  const data = zlib.gunzipSync(fs.readFileSync(file))
  let pos = 0
  let count = 0
  while (pos + 512 <= data.length) {
    const header = data.subarray(pos, pos + 512)
    if (header.every(b => b === 0)) break
    const str = (a, b) => header.subarray(a, b).toString('utf8').replace(/\0.*$/s, '')
    const name = str(0, 100)
    const size = parseInt(str(124, 136).trim() || '0', 8)
    const type = String.fromCharCode(header[156] || 48)
    const prefix = str(345, 500)
    const full = prefix ? `${prefix}/${name}` : name
    const body = pos + 512
    if ((type === '0' || type === '\0') && filter(full)) {
      const out = path.join(dest, ...full.split('/').filter(p => p && p !== '..'))
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, data.subarray(body, body + size))
      count++
    }
    pos = body + Math.ceil(size / 512) * 512
  }
  return count
}
