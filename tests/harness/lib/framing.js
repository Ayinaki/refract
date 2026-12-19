// The packet stream framing `xlate` reads and writes (ARCHITECTURE.md, "xlate: the test seam"):
// each packet is a VarInt length, then that many bytes: a VarInt packet ID and the body.
// No compression, no encryption.

export class FramingError extends Error {}

/** Reads a VarInt at `offset`. Returns `{ value, size }`, or null if the buffer ends inside it. */
export function readVarInt (buf, offset = 0) {
  let value = 0
  let shift = 0
  let pos = offset
  for (;;) {
    if (pos >= buf.length) return null
    const byte = buf[pos++]
    value |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return { value: value | 0, size: pos - offset }
    shift += 7
    if (shift >= 35) throw new FramingError(`VarInt at offset ${offset} is longer than 5 bytes`)
  }
}

export function encodeVarInt (value) {
  const out = []
  let v = value >>> 0
  do {
    let byte = v & 0x7f
    v >>>= 7
    if (v !== 0) byte |= 0x80
    out.push(byte)
  } while (v !== 0)
  return Buffer.from(out)
}

/**
 * Splits a whole stream into frames. Each frame is `{ offset, id, idSize, payload }`, where
 * `payload` is the ID and body together (what minecraft-protocol's parser takes) and `offset`
 * is where the frame's length prefix starts in the stream. Throws a FramingError on a truncated
 * or malformed stream, naming the offset.
 */
export function splitFrames (stream) {
  const { frames, error } = scanFrames(stream)
  if (error) throw new FramingError(error)
  return frames
}

/** As splitFrames, but returns `{ frames, error }`: the frames before a bad one, and why it's bad. */
export function scanFrames (stream) {
  try {
    return { frames: scan(stream), error: null }
  } catch (e) {
    if (!(e instanceof FramingError)) throw e
    return { frames: e.frames, error: e.message }
  }
}

function scan (stream) {
  const frames = []
  const fail = (msg) => { const e = new FramingError(msg); e.frames = frames; return e }
  let pos = 0
  while (pos < stream.length) {
    let len
    try { len = readVarInt(stream, pos) } catch (e) { throw fail(e.message) }
    if (len === null) throw fail(`stream ends inside the length prefix at offset ${pos}`)
    if (len.value < 1) throw fail(`frame at offset ${pos} has length ${len.value}`)
    const start = pos + len.size
    const end = start + len.value
    if (end > stream.length) {
      throw fail(`frame at offset ${pos} says ${len.value} bytes but only ${stream.length - start} remain`)
    }
    const payload = stream.subarray(start, end)
    const id = readVarInt(payload, 0)
    if (id === null) throw fail(`frame at offset ${pos} ends inside its packet ID`)
    frames.push({ offset: pos, id: id.value, idSize: id.size, payload })
    pos = end
  }
  return frames
}

/** Frames one packet: `payload` is the ID and body together. */
export function frame (payload) {
  return Buffer.concat([encodeVarInt(payload.length), payload])
}

/** Frames one packet from an ID and a body. */
export function framePacket (id, body) {
  return frame(Buffer.concat([encodeVarInt(id), body]))
}
