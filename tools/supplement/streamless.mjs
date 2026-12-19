// Lists the data component types a version's jar gives no stream codec of their own, and checks
// that protocol.json reads each of them as network NBT.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/streamless.mjs [version...]
//
// DataComponents registers each type through a builder. A builder that never calls
// networkSynchronized(...) has no stream codec, and DataComponentType$Builder.build() then falls
// back to ByteBufCodecs.fromCodecWithRegistries(codec): the persistent codec's output as network
// NBT, which is what the SlotComponent switch spells `anonymousNbt`. A type that is persistent
// only is therefore still sent, so "no stream codec" never means "never sent". The same fallback
// exists nowhere else: the builders of the other registry-dispatched types (consume effects,
// slot and recipe displays, particles, position sources, entity data serializers) take their
// stream codec as a required argument, and a debug subscription without a value is
// `registerSimple` (see README.md, "Writing the layouts").
//
// Exit status 1 if a type without a stream codec has any layout but `anonymousNbt`, or none.

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { VERSIONS, readJson, readReport, registryEntries, versionDataDir } from './lib/common.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

/** The component names whose builder has no networkSynchronized call, and how many are registered. */
export function streamless (version) {
  const r = spawnSync(process.execPath, [path.join(here, 'javap.mjs'), version, 'net.minecraft.core.component.DataComponents'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error(`javap.mjs failed for ${version}: ${r.stderr}`)
  const lines = r.stdout.replace(/\r/g, '').split('\n')
  const registered = []
  for (let i = 0; i < lines.length; i++) {
    // ldc "name"; invokedynamic -> DataComponents.lambda$static$N; invokestatic register
    const name = lines[i].match(/ldc_w? # \/\/ String ([\w/]+)$/)?.[1]
    const lambda = lines[i + 1]?.match(/-> REF_invokeStatic net\/minecraft\/core\/component\/DataComponents\.(lambda\$static\$\d+):/)?.[1]
    if (name && lambda && lines[i + 2]?.includes('Method register:')) registered.push({ name, lambda })
  }
  const result = []
  for (const { name, lambda } of registered) {
    const head = lines.findIndex(l => l.includes(` ${lambda}(net.minecraft.core.component.DataComponentType$Builder);`))
    if (head < 0) throw new Error(`${version}: no body for ${lambda} (${name})`)
    let end = head + 1
    while (end < lines.length && lines[end].trim() !== '') end++
    const calls = lines.slice(head, end).join('\n')
    if (!calls.includes('DataComponentType$Builder.networkSynchronized')) result.push(name)
  }
  return { registered: registered.length, names: result }
}

let failed = false
const wanted = process.argv.slice(2)
for (const v of VERSIONS.versions) {
  if (wanted.length && !wanted.includes(v.version)) continue
  const { registered, names } = streamless(v.version)
  const proto = readJson(path.join(versionDataDir(v.version), 'protocol.json'))
  const data = proto.types.SlotComponent[1][1].type[1].fields
  const mapper = proto.types.SlotComponentType[1].mappings
  const entries = registryEntries(readReport(v.version, 'registries.json'), 'minecraft:data_component_type')
  if (entries.length !== registered) {
    console.log(`${v.version}: the jar registers ${registered} component types, the data component registry has ${entries.length}`)
    failed = true
  }
  const nameOf = new Map(entries.map(e => [e.name, mapper[String(e.id)]]))
  console.log(`${v.version}: ${names.length} of ${registered} component types have no stream codec`)
  for (const n of names) {
    const layout = data[nameOf.get(n)]
    const ok = layout === 'anonymousNbt'
    if (!ok) failed = true
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${n} -> ${JSON.stringify(layout) ?? 'no layout (void)'}`)
  }
}
if (failed) process.exitCode = 1
