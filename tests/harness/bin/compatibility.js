#!/usr/bin/env node
// Import only explicitly selected reports: of a direct server run, or of a tour in Mojang's own client
// (`client-<version>/<version>/refract/report.json`).
import fs from 'node:fs'
import { directResults, realClientResult, refresh } from '../lib/compatibility.js'

const updates = {}
const files = process.argv.slice(2)
if (files.includes('--check') && files.length !== 1) throw new Error('Use --check on its own')
for (const path of files) {
  if (path === '--check') continue
  const report = JSON.parse(fs.readFileSync(path, 'utf8'))
  if (report.version && report.checks) {
    for (const [id, result] of Object.entries(realClientResult(report))) updates[id] = { ...updates[id], ...result }
    continue
  }
  if (!report.plugin || !report.clients?.length) throw new Error('Expected a direct Refract report')
  if (report.mode === 'translations') throw new Error('A translation scan cannot record gameplay results')
  Object.assign(updates, directResults(report.clients, report.installation))
}
refresh(updates, files.includes('--check'))
