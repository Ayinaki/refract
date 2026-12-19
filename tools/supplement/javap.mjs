// Prints javap's disassembly of one class of a version's server jar with every invokedynamic
// call site replaced by the method it binds, so a codec built from getters and constructors
// (StreamCodec.composite(A, Foo::a, B, Foo::b, Foo::new)) can be read field by field.
//
//     SUPPLEMENT_CACHE=<dir> node tools/supplement/javap.mjs <version> <class> [method-name-filter]
//
// <class> is a binary name such as net.minecraft.network.protocol.game.ClientboundLoginPacket.

import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { cacheDir } from './lib/common.mjs'

const [version, cls, filter] = process.argv.slice(2)
const jar = path.join(cacheDir(), version, 'versions', version, `server-${version}.jar`)
const r = spawnSync('javap', ['-v', '-c', '-p', '-cp', jar, cls], { encoding: 'utf8', maxBuffer: 1 << 28 })
if (r.status !== 0) {
  console.error(r.stderr)
  process.exit(1)
}
const text = r.stdout.replace(/\r/g, '')
// Constant pool: #n = Kind  value
const pool = new Map()
for (const m of text.matchAll(/^\s+#(\d+) = (\w+)\s+(.*?)(?:\s+\/\/\s+(.*))?$/gm)) pool.set(m[1], { kind: m[2], raw: m[3], comment: m[4] })
// Bootstrap methods: index -> the method handles among its arguments.
const boot = new Map()
const bsm = text.split(/^BootstrapMethods:$/m)[1] ?? ''
for (const m of bsm.matchAll(/^\s+(\d+): #\d+ [^\n]*\n\s+Method arguments:\n((?:\s+#\d+ [^\n]*\n)*)/gm)) {
  const args = [...m[2].matchAll(/#\d+ (.*)/g)].map(a => a[1].trim()).filter(a => a.startsWith('REF_'))
  boot.set(m[1], args)
}
let out = text.split(/^SourceFile:|^BootstrapMethods:|^InnerClasses:/m)[0]
out = out.replace(/^Constant pool:[\s\S]*?^\{$/m, '{')
out = out.replace(/invokedynamic\s+#\d+,\s+0\s+\/\/ InvokeDynamic #(\d+):(\w+):(\S+)/g, (all, i, name, desc) => {
  const target = (boot.get(i) ?? []).filter(a => !a.includes('LambdaMetafactory')).join(', ')
  return `invokedynamic ${name}${desc} -> ${target}`
})
out = out.replace(/#\d+(:#\d+)?(, *\d+)?/g, '#').replace(/[ \t]+/g, ' ')
if (filter) {
  // Member headers are the only lines that end in ';' and have no ':' (code, tables and
  // attributes all do).
  const blocks = out.split(/\n(?= [^:\n]*;$)/m)
  console.log(blocks.filter(b => b.split('\n')[0].includes(filter)).join('\n'))
} else console.log(out)
