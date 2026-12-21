#!/usr/bin/env node
// Generate name differences only, from locally generated vanilla reports.
// Input directories contain <release>/generated/reports/registries.json.
import fs from 'node:fs'
import path from 'node:path'
import minecraftData from 'minecraft-data'
import { gameVersionOf, RELEASES } from '../lib/versions.js'

const roots = process.argv.slice(2)
if (!roots.length) throw new Error('Pass the parent directories of the vanilla report trees')
const result = {}
for (const [protocol, base] of [[751, 754], [753, 754], [754, 754], [757, 758], [761, 760], [762, 763], [766, 767]]) {
  const releases = RELEASES.get(protocol).slice().reverse()
  const report = releases.flatMap(v => roots.map(dir => path.join(dir, v, 'generated', 'reports', 'registries.json'))).find(p => fs.existsSync(p))
  if (!report) throw new Error('No vanilla registry report for ' + releases.join('/'))
  const actual = new Set(Object.keys(JSON.parse(fs.readFileSync(report))['minecraft:sound_event'].entries))
  const names = new Set(minecraftData(gameVersionOf(base)).soundsArray.map(s => 'minecraft:' + s.name))
  result[protocol] = {
    base,
    add: [...actual.difference(names)].sort(),
    remove: [...names.difference(actual)].sort()
  }
}
fs.writeFileSync(new URL('../lib/sound-deltas.json', import.meta.url), JSON.stringify(result, null, 2) + '\n')
