import { spawnSync } from 'node:child_process'

// Each protocol gets a fresh translation session. The native stream is the control.
export function translate (xlate, protocol, input) {
  if (protocol === 779) return input
  const args = ['--server', '779', '--client', String(protocol), '--state', 'play', '--bound', 'clientbound', '--strict']
  const run = spawnSync(xlate, args, { input, maxBuffer: 16 * 1024 * 1024 })
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(protocol + ': ' + run.stderr.toString().slice(0, 300))
  return run.stdout
}
