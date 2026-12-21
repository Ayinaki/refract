// One record per wire protocol. A release family passes only when every member passes.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { RELEASES, PROTOCOLS, gameVersionOf } from './versions.js'

const file = name => path.join(repoRoot(), name)
const resultsFile = file('docs/compatibility.json')
export const minimum = Number(fs.readFileSync(file('plugin/translate.calx'), 'utf8').match(/const MIN_CLIENT: i32 = (\d+)/)[1])
const columns = ['join', 'play', 'online']
const labels = ['Offline join', 'Gameplay', 'Online login']
const stages = 'login spawn chunks move chat blocks inventory entities container weather sign tablist damage death dimension explore stay leave'.split(' ')

// The runner dispatches 776 through 779 to the modern client, and older
// versions to Mineflayer. Keep the native release in the same regression run.
export function directClients () {
  return PROTOCOLS.filter(id => id >= minimum && id <= 779).reverse().map(gameVersionOf)
}

export function directResult (client) {
  if (!RELEASES.has(client.protocol) || !Array.isArray(client.stages) || typeof client.ok !== 'boolean') {
    throw new Error('Expected a direct client result with a known protocol')
  }
  if (client.announced !== client.protocol) {
    throw new Error(`Cannot record protocol ${client.protocol} without its matching handshake. Rerun the direct client.`)
  }
  const passed = name => client.stages.includes(name + ':pass')
  const join = !client.translations?.issues?.length && ['login', 'spawn', 'chunks'].every(passed)
  const play = join && client.ok && client.leftCleanly && stages.every(passed)
  return { join, play: Boolean(play) }
}

// A repeated client must pass every attempt in the same report.
export function directResults (clients, installation) {
  // Older summaries predate the installation field. Never certify a debug
  // policy just because the importing shell has since cleared its override.
  if (installation !== undefined && installation !== 'drop-in') {
    throw new Error('Record results using the default one-file installation')
  }
  const updates = {}
  for (const c of clients) {
    const result = directResult(c)
    const prior = updates[c.protocol]
    updates[c.protocol] = prior
      ? { join: prior.join && result.join, play: prior.play && result.play }
      : result
  }
  return updates
}

export function families () {
  const groups = new Map()
  for (const [id, versions] of RELEASES) {
    const version = versions[0]
    const key = version.startsWith('1.') ? version.split('.').slice(0, 2).join('.') : version
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(id)
  }
  return [...groups].reverse()
}

export function summary (results, ids, field) {
  const count = ids.filter(id => results[id]?.[field] === true).length
  if (count === ids.length) return 'pass'
  if (count) return `${count}/${ids.length}`
  if (ids.some(id => results[id]?.[field] === false)) return 'failed'
  return ids.every(id => id < minimum) ? 'unavailable' : 'pending'
}

const white = '#f5f5ff'
const soft = '#bebfdf'
const mint = '#4fe6a7'
function text (x, y, value, size, color = white, weight = 500, anchor = 'start') {
  return `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${value.replaceAll('&', '&amp;')}</text>`
}

function badge (x, y, value, scale = 1) {
  const symbol = {
    pass: `<circle r="19" fill="${mint}"/><path d="m-8 0 5.5 5.5L9-6" stroke="#0d3830" fill="none" stroke-width="4.5"/>`,
    pending: '<circle r="11" fill="none" stroke="#a7a9cc" stroke-width="3"/>',
    unavailable: '<path d="M-8 0H8" stroke="#747798" stroke-width="4"/>',
    failed: '<circle r="18" fill="#542d43"/><path d="m-6-6 12 12m0-12L-6 6" stroke="#ff96ad" stroke-width="4"/>'
  }[value] ?? `<rect x="-25" y="-18" width="50" height="36" rx="10" fill="#483720"/>${text(0, 7, value, 21, '#ffcf79', 700, 'middle')}`
  return `<g transform="translate(${x} ${y}) scale(${scale})" stroke-linecap="round" stroke-linejoin="round">${symbol}</g>`
}

export function chart (results) {
  const groups = families()
  const mark = fs.readFileSync(file('assets/brand/mark.svg'), 'utf8').match(/<g [^]*<\/g>/)[0]
  const start = 239
  const cell = 79
  const end = start + groups.length * cell
  const width = end + 32
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="490" viewBox="0 0 ${width} 490" role="img" aria-labelledby="title description" font-family="Arial, Liberation Sans, sans-serif">`,
    '<title id="title">Refract • Minecraft Java compatibility</title>',
    '<desc id="description">Client versions from 26.4.1 to 1.8 on Calcite 26.4.1. See the linked table for results by protocol.</desc>',
    `<rect width="${width}" height="490" rx="24" fill="#101127"/>`,
    `<g transform="translate(34 22) scale(4.55)">${mark}</g>`,
    text(122, 48, 'REFRACT   /   MINECRAFT JAVA', 18, '#99d8fa', 700),
    text(120, 87, 'Client compatibility', 38, white, 700),
    text(end - 5, 48, 'SERVER', 18, '#b0acd6', 700, 'end'),
    text(end - 5, 86, 'Calcite 26.4.1', 32, white, 700, 'end'),
    `<rect x="32" y="119" width="${end - 32}" height="263" rx="17" fill="#1c1e3a"/>`,
    `<path d="M49 119H${end - 17}q17 0 17 17v45H32v-45q0-17 17-17" fill="#29294c"/>`,
    text(55, 158, 'Client version', 23, '#dad9f9', 700)
  ]
  labels.forEach((label, i) => {
    const top = 181 + i * 67
    svg.push(`<path d="M32 ${top}H${end}" stroke="#404064" stroke-width="1.5"/>`)
    svg.push(text(55, top + 42, label, 24, white, 600))
  })
  groups.forEach(([name, ids], i) => {
    const left = start + cell * i
    const x = left + cell / 2
    svg.push(`<path d="M${left} 119v263" stroke="#404064" stroke-width="1.2"/>`)
    svg.push(text(x, 158, name, name.length > 5 ? 21 : 23, '#e6e3ff', 700, 'middle'))
    columns.forEach((key, j) => svg.push(badge(x, 214 + j * 67, summary(results, ids, key))))
  })
  const statuses = new Set(groups.flatMap(([, ids]) => columns.map(k => summary(results, ids, k))))
  const complete = PROTOCOLS.filter(id => columns.every(key => results[id]?.[key] === true)).length
  const key = [['pass', 'All passed']]
  const fraction = [...statuses].find(s => s.includes('/'))
  if (fraction) key.push([fraction, fraction.replace('/', ' of ') + ' passed'])
  if (statuses.has('pending')) key.push(['pending', 'Not tested'])
  if (statuses.has('unavailable')) key.push(['unavailable', 'Not supported yet'])
  if (statuses.has('failed')) key.push(['failed', 'Failed'])
  let x = 51
  for (const [sample, label] of key) {
    svg.push(badge(x, 424, sample, 0.8), text(x + 32, 432, label, 22, soft, 500))
    x += label.length * 12 + 87
  }
  svg.push(text(end - 6, 432, `${complete} of ${PROTOCOLS.length} protocols passed all three checks`, 22, complete === PROTOCOLS.length ? mint : soft, 700, 'end'))
  svg.push(text(36, 470, 'Development build  •  18 offline gameplay tests  •  Online login uses a local session service  •  26.4.1 connects natively', 21, '#aeb2d4'))
  return svg.join('\n') + '\n</svg>\n'
}

function table (results) {
  const lines = [
    '# Client compatibility on Calcite 26.4.1', '',
    'Each row represents one Java protocol. Releases sharing a protocol are listed together. The tests use one representative client per protocol. Protocol 779 is native.', '',
    'Join requires reaching the world and receiving chunks. Play requires all 18 stages and a clean disconnect. Both use offline mode. Online login uses a local test session service. See the separate [real-client checks](dev/TESTING.md#real-client-checks) for selected releases.', '',
    'A dash means the route is unavailable. An open circle means the test is still pending. Results use a development server with [connection heaps](https://github.com/ellipog/calcite/pull/1329), [plugin placement](https://github.com/ellipog/calcite/pull/1333) and the full 1.8–26.3 host login exchange developed for [Calcite #1350](https://github.com/ellipog/calcite/pull/1350). See [test coverage and known limits](dev/CALCITE_LIMITS.md).', '',
    '| Client releases | Protocol | Join | Play | Online login |', '|---|---:|:---:|:---:|:---:|'
  ]
  for (const id of [...PROTOCOLS].reverse()) {
    const names = RELEASES.get(id)
    const name = names.length === 1 ? names[0] : names[0] + '–' + names.at(-1)
    const cells = columns.map(key => ({ pass: '✅', failed: 'Failed', unavailable: '—', pending: '○' })[summary(results, [id], key)])
    lines.push(`| ${name} | ${id} | ${cells.join(' | ')} |`)
  }
  return lines.join('\n') + '\n'
}

export function refresh (updates = {}, check = false) {
  if (!check && process.env.REFRACT_EXPLICIT_GRANT === '1' && Object.keys(updates).length) {
    throw new Error('Record results using the default one-file installation')
  }
  const results = JSON.parse(fs.readFileSync(resultsFile, 'utf8'))
  for (const [id, changes] of Object.entries(updates)) results[id] = { ...results[id], ...changes }
  const rows = []
  for (const [id, record] of Object.entries(results)) {
    if (!RELEASES.has(Number(id)) || String(Number(id)) !== id ||
        Object.entries(record).some(([key, value]) => !columns.includes(key) || typeof value !== 'boolean') ||
        (record.play && !record.join) || (record.join && Number(id) < minimum)) throw new Error(`Invalid compatibility result for ${id}`)
    rows.push(`  "${id}": ${JSON.stringify(Object.fromEntries(columns.filter(k => k in record).map(k => [k, record[k]])))}`)
  }
  for (const [target, content] of [
    [resultsFile, '{\n' + rows.join(',\n') + '\n}\n'],
    [file('assets/compatibility.svg'), chart(results)],
    [file('docs/COMPATIBILITY.md'), table(results)]
  ]) {
    if (check) {
      if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== content.replaceAll('\r\n', '\n')) {
        throw new Error(`Stale ${target}. Run node tests/harness/bin/compatibility.js`)
      }
    } else fs.writeFileSync(target, content)
  }
}
