// Reads the SNBT that Calcite's `data get` prints. Numbers lose their type suffix, booleans are
// 0 and 1, and typed arrays become plain arrays: the suite compares values, not tag types.
export function parseSnbt (text) {
  let i = 0
  const fail = what => { throw new Error(`bad SNBT at ${i}: ${what} in ${text.slice(Math.max(0, i - 20), i + 20)}`) }
  const space = () => { while (/\s/.test(text[i] ?? '')) i++ }
  const expect = c => { space(); if (text[i] !== c) fail(`expected ${c}`); i++ }

  function quoted () {
    const quote = text[i++]
    let out = ''
    while (text[i] !== quote) {
      if (i >= text.length) fail('unterminated string')
      if (text[i] === '\\') {
        i++
        const code = { n: '\n', t: '\t', r: '\r', s: ' ', b: '\b', f: '\f' }[text[i]]
        const width = { x: 2, u: 4, U: 8 }[text[i]]
        if (width) {
          out += String.fromCodePoint(parseInt(text.slice(i + 1, i + 1 + width), 16))
          i += width
        } else out += code ?? text[i]
      } else out += text[i]
      i++
    }
    i++
    return out
  }

  function word () {
    const start = i
    while (/[\w.+-]/.test(text[i] ?? '')) i++
    const s = text.slice(start, i)
    if (!s) fail('expected a value')
    if (s === 'true') return 1
    if (s === 'false') return 0
    const n = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[bBsSlLfFdD]?$/.exec(s)
    return n ? Number(n[1]) : s
  }

  function list () {
    i++
    if (/[BIL]/.test(text[i]) && text[i + 1] === ';') i += 2
    const out = []
    for (space(); text[i] !== ']'; space()) {
      out.push(value())
      space()
      if (text[i] === ',') i++
      else if (text[i] !== ']') fail('expected , or ]')
    }
    i++
    return out
  }

  function compound () {
    i++
    const out = {}
    for (space(); text[i] !== '}'; space()) {
      const key = /["']/.test(text[i]) ? quoted() : String(word())
      expect(':')
      out[key] = value()
      space()
      if (text[i] === ',') i++
      else if (text[i] !== '}') fail('expected , or }')
    }
    i++
    return out
  }

  function value () {
    space()
    if (text[i] === '{') return compound()
    if (text[i] === '[') return list()
    if (text[i] === '"' || text[i] === "'") return quoted()
    return word()
  }

  const result = value()
  space()
  if (i !== text.length) fail('trailing text')
  return result
}
