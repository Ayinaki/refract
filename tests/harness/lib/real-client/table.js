// What a run came to for each version, in the words the reports use.

const clean = (line) => String(line ?? '').replace(/^\[stderr\] /, '').replace(/^\[[^\]]*\] \[[^\]]*\]: ?/, '').replaceAll('|', '\\|').replaceAll('`', '\'').slice(0, 260)

function word (r) {
  if (!r) return 'not run'
  if (r.crashes.length) return 'crashed'
  if (r.gaveUp) return r.joinedMs === null ? 'refused' : 'dropped'
  if (r.joinedMs === null) return /port|Calcite did not|Xvfb|window/.test(r.error ?? '') ? 'not run' : 'did not join'
  if (r.error) return 'failed'
  return 'joined and stayed'
}

/**
 * The outcome of a version from its two reports, on Calcite with Refract and on Mojang's own
 * server. When the control did not get in either, the run says nothing about Refract.
 */
export function outcome (refract, control) {
  const result = word(refract)
  const other = control ? word(control) : 'not run'
  const failed = refract?.checks.filter(c => !c.ok) ?? []
  const why = []
  if (refract?.gaveUp) why.push(clean(refract.gaveUp))
  else if (refract?.error) why.push(clean(refract.error))
  why.push(...failed.map(c => `${c.name}: ${clean(c.error)}`))
  if (refract?.faults.length) why.push(clean(refract.faults[0]))
  if (refract && refract.joinedMs !== null && !refract.cleanLeave && !refract.error) why.push('did not leave cleanly')
  return {
    result: result === 'joined and stayed' && failed.length ? 'joined, some checks failed' : result,
    control: other,
    passed: refract ? `${refract.checks.length - failed.length} of ${refract.checks.length}` : '',
    log: refract?.troubles.length ?? '',
    why: why.join('<br>')
  }
}

const order = (v) => v.split('.').map(n => n.padStart(3, '0')).join('.')

export function table (rows) {
  const out = ['| Version | With Refract | Control | Checks | New in the log | Why |', '|---|---|---|---|---|---|']
  for (const r of [...rows].sort((a, b) => order(a.version) < order(b.version) ? -1 : 1)) {
    out.push(`| ${r.version} | ${r.result} | ${r.control} | ${r.passed} | ${r.log} | ${r.why} |`)
  }
  const counts = new Map()
  for (const r of rows) counts.set(r.result, (counts.get(r.result) ?? 0) + 1)
  out.push('', [...counts].map(([k, n]) => `${k}: ${n}`).join(', '))
  return out.join('\n') + '\n'
}
