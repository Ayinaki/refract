// The part of a class's javap text that can decide its wire format: methods that take or give a
// byte buffer or a stream codec, the codec-building calls of its static initializer, and for an
// enum its constants in order. Two versions of a class with the same wire view encode the same way,
// as long as the classes they call encode the same way too.

const CODEC_LINE = /StreamCodec|ByteBufCodecs|EntityDataSerializers|ByteBuf/

export function wireView (text) {
  if (!text) return ''
  const lines = text.replace(/[ \t]+/g, ' ').split('\n')
  const out = []
  const isEnum = / extends java\.lang\.Enum</.test(lines.find(l => / class /.test(l)) ?? '')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const isMember = /^ \S/.test(line) && !/^ (Code|Exception table):/.test(line)
    if (!isMember) { i++; continue }
    // A member runs until the next line at member indentation.
    let j = i + 1
    while (j < lines.length && !/^ \S/.test(lines[j]) && lines[j] !== '}') j++
    while (j < lines.length && /^ (Code|Exception table):/.test(lines[j])) {
      j++
      while (j < lines.length && !/^ \S/.test(lines[j]) && lines[j] !== '}') j++
    }
    const body = lines.slice(i + 1, j)
    if (/^ static \{\};/.test(line)) {
      out.push(line, ...body.filter(l => CODEC_LINE.test(l)))
    } else if (/ByteBuf|StreamCodec/.test(line)) {
      out.push(line, ...body)
    } else if (isEnum && / static final .* \w+;$/.test(line) && line.includes(lines.find(l => / class /.test(l)).match(/class (\S+)/)[1])) {
      out.push(line)
    }
    i = j
  }
  // Bytecode offsets shift whenever code before them changes, which says nothing about the wire.
  return out.map(l => l.replace(/^(\s*)\d+: /, '$1')).join('\n')
}
