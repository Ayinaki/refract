// Calcite's own protocol bot (src/rig/session.calx, MIT), built from a Calcite checkout as a
// client of protocol 778 or 779, with the 26.4 online-mode key exchange added. The bot as Calcite
// ships it only logs in offline; with this change it answers the server's `key` and
// `apply_options` packets, and still logs in offline where the server sends neither.
//
// `calx` on PATH must be the toolchain the checkout builds with. The sources are copied into the
// harness cache first, so nothing is written to the checkout.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { cacheRoot } from '../tests/harness/lib/paths.js'

function patch (file, from, to) {
  const text = fs.readFileSync(file, 'utf8')
  const next = text.replace(from, to)
  if (next === text) throw new Error(`can't patch ${file}: Calcite's source has changed; update upstream/bot.mjs`)
  fs.writeFileSync(file, next)
}

/** Calcite's session bot with the online-mode key exchange added, as protocol `protocol`.
 * The online check alone reads the expected hasJoined value from a private pipe.
 * Never send this variant's stdout to a log or a saved session record. */
export function sessionBot (calciteSrc, protocol, { reportAuthentication = false } = {}) {
  const commit = execFileSync('git', ['-C', calciteSrc, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  const name = `calcite-session-online-${protocol}-${commit}${reportAuthentication ? '-verify' : ''}`
  const exe = path.join(cacheRoot(), name, process.platform === 'win32' ? 'session.exe' : 'session')
  if (fs.existsSync(exe)) return exe
  const src = path.join(cacheRoot(), `${name}-src`)
  fs.rmSync(src, { recursive: true, force: true })
  fs.mkdirSync(path.join(src, 'bench'), { recursive: true })
  fs.cpSync(path.join(calciteSrc, 'src'), path.join(src, 'src'), { recursive: true })
  fs.cpSync(path.join(calciteSrc, 'bench', 'properties'), path.join(src, 'bench', 'properties'), { recursive: true })
  fs.copyFileSync(path.join(calciteSrc, 'calx.toml'), path.join(src, 'calx.toml'))
  const session = path.join(src, 'src', 'rig', 'session.calx')
  patch(session,
    'import protocol.login.{ClientboundLoginFinished, FLAG_COMPRESSION, ServerboundHello, ServerboundLoginAcknowledged}',
    'import protocol.login.{ClientboundKey, ClientboundLoginFinished, FLAG_COMPRESSION, KeySignature, ServerboundHello, ServerboundKey, ServerboundLoginAcknowledged, ServerboundOptionsApplied}\n' +
    'import auth.session.{SessionKeys, iv_pair, x25519_public_der}\n' +
    'import std.crypto.{X25519Key}')
  patch(session, '    compression: i32 = -1\n', '    compression: i32 = -1\n    session_keys: List<SessionKeys> = List<SessionKeys>()\n')
  patch(session,
    '                    if name == "setup_compression" {\n                        self.compression = r.varint()!\n',
    '                    if name == "key" {\n' +
    '                        let k = ClientboundKey.read(mut r)!\n' +
    '                        let mine = X25519Key.generate()\n' +
    '                        let keys = SessionKeys.derive(PROTOCOL_VERSION, k.salt, k.should_authenticate, false, mine, self.name.copy(), k.server_key, k.server_id) ?? panic("the server\'s key doesn\'t read")\n' +
    (reportAuthentication ? '                        if k.should_authenticate { println("hasJoined {PROTOCOL_VERSION} {self.name} {keys.auth_digest()}") }\n' : '') +
    '                        self.send(net, packet(ServerboundKey { client_key: x25519_public_der(mine.public_key()), signature: KeySignature { bytes: keys.integrity_digest() } }, State.Login))\n' +
    '                        self.session_keys.push(keys)\n' +
    '                    } else if name == "apply_options" {\n' +
    '                        self.send(net, packet(ServerboundOptionsApplied {}, State.Login))\n' +
    '                        if not self.session_keys.is_empty() {\n' +
    '                            let ivs = iv_pair(self.session_keys[0].integrity_digest())\n' +
    '                            self.codec.start_encryption(self.session_keys[0].stream_a_to_b.copy(), ivs.server_to_client, self.session_keys[0].stream_b_to_a.copy(), ivs.client_to_server)\n' +
    '                        }\n' +
    '                    } else if name == "setup_compression" {\n                        self.compression = r.varint()!\n')
  if (protocol !== 779) {
    patch(path.join(src, 'src', 'protocol', 'ids.calx'), 'pub const PROTOCOL_VERSION: i32 = 779', `pub const PROTOCOL_VERSION: i32 = ${protocol}`)
    // 26.4 names a game rule by its identifier, where 26.4.1 sends its ID (docs/steps/diff/s778_779.md).
    patch(path.join(src, 'src', 'protocol', 'play.calx'),
      /( {4}fn write\(self, w: mut Writer\) \{\n {8}let rules = builtin_entries\(66\)\n[\s\S]*?w\.refuse\("Game rule \{self\.rule\.to_string\(\)\} isn't registered"\)\n {4}\})/,
      '    fn write(self, w: mut Writer) {\n        w.string(self.rule.to_string(), 32767)\n        w.string(self.value, 32767)\n    }')
  }
  fs.mkdirSync(path.dirname(exe), { recursive: true })
  console.log(`building Calcite's session bot as protocol ${protocol} with the key exchange into ${exe}`)
  execFileSync('calx', ['build', '--release', 'src/rig/session.calx', '-o', exe], { cwd: src, stdio: 'inherit' })
  return exe
}
