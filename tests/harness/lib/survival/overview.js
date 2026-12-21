// The same findings the other way round: per stage and problem, which protocols have it.

/** `{ matrix, problems, keys, fastClicks, stale }` over the reports of many clients. */
export function overview (reports) {
  const matrix = {}
  const problems = new Map()
  const keys = {}
  const fastClicks = {}
  const stale = new Map()
  const add = (map, id, value, protocol) => {
    if (!map.has(id)) map.set(id, { ...value, protocols: [] })
    const { protocols } = map.get(id)
    if (!protocols.includes(protocol)) protocols.push(protocol)
  }
  for (const { protocol, stages } of reports) {
    matrix[protocol] = Object.fromEntries(stages.map(s => [s.name, s.status]))
    for (const s of stages) {
      for (const { problem } of s.problems) add(problems, `${s.name}|${problem}`, { stage: s.name, problem, status: s.status }, protocol)
      for (const k of s.stale ?? []) add(stale, `${s.name}|${k.reason}`, { stage: s.name, ...k }, protocol)
      for (const key of s.detail?.keys ?? []) (keys[key] ??= []).push(protocol)
      if (s.name === 'fast-clicks' && s.detail) fastClicks[protocol] = `${s.detail.ghosts}/${s.detail.tries}`
    }
  }
  return { matrix, problems: [...problems.values()], keys, fastClicks, stale: [...stale.values()] }
}
