import { scanFrames } from './framing.js'
import { loadVersion } from './versions.js'
import { normState, normBound, parsePacket } from './protocol.js'

/**
 * Validates a framed packet stream against one version, state and bound.
 * Returns the report object `validate` prints. A framing error ends the report early with
 * `framingError` set; the packets before it are still reported.
 */
export function validateStream (stream, { version, state, bound, prefer, compiled = true, withData = false }) {
  const v = loadVersion(version, { prefer })
  const st = normState(state)
  const dir = normBound(bound)
  const report = {
    version: { protocol: v.protocol, gameVersion: v.gameVersion, source: v.source, data: v.dataName },
    state: st,
    bound: dir === 'toClient' ? 'clientbound' : 'serverbound',
    total: 0,
    passed: 0,
    failed: 0,
    framingError: null,
    packets: []
  }
  const { frames, error } = scanFrames(stream)
  report.framingError = error
  frames.forEach((f, index) => {
    const r = parsePacket(v, st, dir, f.payload, { compiled })
    const ok = r.parsed && r.consumed
    const entry = {
      index,
      offset: f.offset,
      id: r.id,
      name: r.name,
      size: r.size,
      parsed: r.parsed,
      consumed: r.consumed,
      ok,
      error: r.error
    }
    if (withData) entry.data = r.data
    report.packets.push(entry)
    report.total++
    if (ok) report.passed++
    else report.failed++
  })
  report.ok = report.failed === 0 && report.framingError === null
  return report
}
