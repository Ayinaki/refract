// One record per wire protocol. A release family passes only when every member passes.
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './paths.js'
import { RELEASES, PROTOCOLS, gameVersionOf } from './versions.js'
import { Canvas, place, rect, text, textWidth } from '../../../tools/brand/pixel.js'

const file = name => path.join(repoRoot(), name)
const resultsFile = file('docs/compatibility.json')
export const minimum = Number(fs.readFileSync(file('plugin/translate.calx'), 'utf8').match(/const MIN_CLIENT: i32 = (\d+)/)[1])
const columns = ['join', 'play', 'online']
// Beside those: the release of Mojang's own client that played a whole visit, or false if it failed.
const fields = [...columns, 'client']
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

// The last check of the tour in `real-client.js`, so a report without it is of something shorter.
const LAST_OF_TOUR = 'play on after joining again'

/** What the report of a tour in Mojang's own client says of its protocol. */
export function realClientResult (report) {
  const [protocol] = [...RELEASES].find(([, versions]) => versions.includes(report.version)) ?? []
  if (!protocol || report.server !== 'calcite' || !Array.isArray(report.checks) || typeof report.ok !== 'boolean') {
    throw new Error('Expected the report of a real client on Calcite')
  }
  if (report.ok && !report.checks.some(c => c.name === LAST_OF_TOUR)) throw new Error(`The client of ${report.version} did not play the whole tour`)
  return { [protocol]: { client: report.ok ? report.version : false } }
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

// The palette and lettering of assets/brand.
const paper = '#E4F3F7'
const ice = '#A6CFDB'
const slate = '#649FB1'
const line = '#2F505C'
const ink = '#10171A'

// Status marks on a 9 x 9 grid. Each has its own shape, so the chart reads without colour.
const marks = {
  pass: ['ooooooooo', 'ooooooooo', 'ooooooo##', 'oooooo##o', 'o##oo##oo', 'oo####ooo', 'ooo##oooo', 'ooooooooo', 'ooooooooo'],
  pending: ['.........', '.ooooooo.', '.o.....o.', '.o.....o.', '.o.....o.', '.o.....o.', '.o.....o.', '.ooooooo.', '.........'],
  unavailable: ['.........', '.........', '.........', '.........', '.ooooooo.', '.........', '.........', '.........', '.........'],
  failed: ['ooooooooo', 'o##ooo##o', 'oo##o##oo', 'ooo###ooo', 'ooo###ooo', 'oo##o##oo', 'o##ooo##o', 'ooooooooo', 'ooooooooo']
}
const markColors = { pass: paper, pending: slate, unavailable: line, failed: '#E08A6B' }

function badge (x, y, value, cell = 4) {
  const rows = marks[value]
  if (!rows) return rect(x - 27, y - 18, 54, 36, slate) + text(value, x, y + 11, 1.5, ink, 'middle')
  const canvas = new Canvas(9, 9)
  canvas.sprite(rows, { o: markColors[value], '#': ink })
  return place(canvas.paths(), x - 4.5 * cell, y - 4.5 * cell, cell)
}

export function chart (results) {
  const groups = families()
  const mark = fs.readFileSync(file('assets/brand/mark-dark.svg'), 'utf8').match(/<g>[^]*<\/g>/)[0]
  const start = 264
  const cell = 79
  const end = start + groups.length * cell
  const width = end + 32
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="490" viewBox="0 0 ${width} 490" role="img" aria-labelledby="title description">`,
    '<title id="title">Refract • Minecraft Java compatibility</title>',
    '<desc id="description">Client versions from 26.4.1 to 1.8 on Calcite 26.4.1. See the linked table for results by protocol.</desc>',
    rect(0, 0, width, 490, ink),
    place(mark, 28, 14, 3),
    text('Client compatibility', 142, 60, 2.5, '#FFFFFF'),
    text('Minecraft Java Edition', 142, 97, 1.5, ice),
    text('Calcite 26.4.1', end, 60, 2.5, '#FFFFFF', 'end'),
    text('Server', end, 97, 1.5, ice, 'end'),
    rect(32, 119, end - 32, 62, line),
    rect(32, 181, end - 32, 201, '#1A262B'),
    text('Client version', 52, 161, 1.5, '#FFFFFF')
  ]
  labels.forEach((label, i) => {
    const top = 181 + i * 67
    if (i) svg.push(rect(32, top - 1, end - 32, 2, line))
    svg.push(text(label, 52, top + 45, 1.5, '#FFFFFF'))
  })
  groups.forEach(([name, ids], i) => {
    const x = start + cell * i + cell / 2
    svg.push(text(name, x, 161, 1.5, '#FFFFFF', 'middle'))
    columns.forEach((key, j) => svg.push(badge(x, 214.5 + j * 67, summary(results, ids, key))))
  })
  const statuses = new Set(groups.flatMap(([, ids]) => columns.map(k => summary(results, ids, k))))
  const complete = PROTOCOLS.filter(id => columns.every(key => results[id]?.[key] === true)).length
  const key = [['pass', 'All passed']]
  const fraction = [...statuses].find(s => s.includes('/'))
  if (fraction) key.push([fraction, fraction.replace('/', ' of ') + ' passed'])
  if (statuses.has('pending')) key.push(['pending', 'Not tested'])
  if (statuses.has('unavailable')) key.push(['unavailable', 'Not supported yet'])
  if (statuses.has('failed')) key.push(['failed', 'Failed'])
  let x = 45
  for (const [sample, label] of key) {
    const left = sample.includes('/') ? x + 14 : x
    svg.push(badge(left, 418, sample, 3), text(label, left + (left > x ? 38 : 25), 429, 1.5, ice))
    x = left + 76 + textWidth(label, 1.5)
  }
  svg.push(text(`${complete} of ${PROTOCOLS.length} protocols passed all three checks`, end, 429, 1.5, complete === PROTOCOLS.length ? '#FFFFFF' : ice, 'end'))
  svg.push(text('Development build • 18 offline gameplay tests • Online login uses a local session service • 26.4.1 connects natively', 32, 470, 1.5, ice))
  return svg.join('\n') + '\n</svg>\n'
}

function table (results) {
  const lines = [
    '# Which versions can join a Calcite 26.4.1 server with Refract', '',
    'Releases in one row speak the same protocol. 26.4.1 is the server\'s own version and needs no translation.', '',
    '**Join**, **Play** and **Online login** are played by bots: programs that speak a version\'s protocol, compared with the server at every step.', '',
    '- **Join**: the bot reaches the world and gets its chunks.',
    '- **Play**: it goes through 18 stages of ordinary play, such as moving, chat, blocks, chests, mobs, death and the Nether, and leaves cleanly.',
    '- **Online login**: it logs in with an account, at a login service of our own and not Mojang\'s.', '',
    '**Mojang\'s own client** is the game itself. The release named there played a whole visit on a server with nothing set up: it took the texture pack if its version gets one, dug and placed newer blocks, opened a chest, crafted, hit a mob, died, went through a portal, left and joined again, with no error in its log. ○ means that no release has passed the visit yet, or that nobody has tried. *Failed* means that a step of it went wrong, not that the version can\'t join: on 1.19 to 1.19.3 it is one block, leaf litter, that can\'t be clicked. [What a player sees](../plugin/README.md#what-your-players-see) and [what doesn\'t work yet](../plugin/README.md#what-doesnt-work-yet) are in the guide.', '',
    '| Client releases | Protocol | Join | Play | Online login | Mojang\'s own client |', '|---|---:|:---:|:---:|:---:|:---:|'
  ]
  for (const id of [...PROTOCOLS].reverse()) {
    const names = RELEASES.get(id)
    const name = names.length === 1 ? names[0] : names[0] + '–' + names.at(-1)
    const cells = columns.map(key => ({ pass: '✅', failed: 'Failed', unavailable: '—', pending: '○' })[summary(results, [id], key)])
    const client = results[id]?.client
    lines.push(`| ${name} | ${id} | ${cells.join(' | ')} | ${client ? `✅ ${client}` : client === false ? 'Failed' : '○'} |`)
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
        Object.entries(record).some(([key, value]) => !fields.includes(key) || (typeof value !== 'boolean' && !(key === 'client' && RELEASES.get(Number(id)).includes(value)))) || record.client === true ||
        (record.play && !record.join) || (record.join && Number(id) < minimum)) throw new Error(`Invalid compatibility result for ${id}`)
    rows.push(`  "${id}": ${JSON.stringify(Object.fromEntries(fields.filter(k => k in record).map(k => [k, record[k]])))}`)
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
