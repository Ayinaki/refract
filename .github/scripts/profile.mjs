// Says which functions a CPU profile spent its time in, alone and with what they call.
import fs from 'node:fs'
import path from 'node:path'
for (const f of fs.readdirSync(process.argv[2])) {
  const { nodes, samples, timeDeltas } = JSON.parse(fs.readFileSync(path.join(process.argv[2], f)))
  const by = new Map(nodes.map(n => [n.id, { ...n, own: 0 }]))
  samples.forEach((s, i) => { by.get(s).own += timeDeltas[i] })
  const up = new Map(nodes.flatMap(n => (n.children ?? []).map(c => [c, n.id])))
  const name = n => `${n.callFrame.functionName || '(anonymous)'} ${path.basename(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`
  const [own, all] = [new Map(), new Map()]
  for (const n of by.values()) {
    own.set(name(n), (own.get(name(n)) ?? 0) + n.own)
    const seen = new Set()
    for (let at = n.id; at !== undefined; at = up.get(at)) {
      const k = name(by.get(at)); if (seen.has(k)) continue
      seen.add(k); all.set(k, (all.get(k) ?? 0) + n.own)
    }
  }
  const total = timeDeltas.reduce((a, b) => a + b)
  console.log(f, Math.round(total / 1000), 'ms')
  for (const [title, m] of [['alone', own], ['with what they call', all]]) {
    console.log(`-- ${title}`)
    for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`${(v / total * 100).toFixed(1).padStart(5)} %  ${Math.round(v / 1000)} ms  ${k}`)
  }
}
