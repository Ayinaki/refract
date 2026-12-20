# Requests from the plugin

Things the Calcite plugin (`plugin/`) found that Calcite could change. Written against Calcite
`29d55d1`. None of the three was sent to the Calcite project: Calcite's plugin API 1.3 (#1263,
merged 2026-12-20) answered all of them first. Each one below says where it stands on Calcite
`main` at `05aaf2bd`. What was checked, and the one pull request that was opened, is in
`upstream/README.md`.

## For Calcite

### Let a plugin say a connection speaks another version

A plugin can rewrite a 26.4 client's handshake to 779, but in online mode Calcite derives the
session keys from its own `PROTOCOL_VERSION` (`SessionKeys.derive` in `key_packet`,
`src/server/network.calx`), so the client and server keys differ and the login fails. A way for a
handshake interception to mark the connection with the client's real protocol, used for the key
derivation, would let 26.4 clients join in online mode too. It would also give later calls a
per-connection fact to read, which the net scope has no way to keep today: the heap is reset
after every call, and `data_read`, `data_write` and `config_read` are not in the net scope.

**On `main`: done.** The keys are derived from the protocol the client announced, with no call
needed, and `connection_translate` or `connection_protocol_set` can set it. A plugin keeps state
per connection with `connection_state_read` and `connection_state_write`, and `config_read`
works in a net call. Checked: the plugin as it is, built against `main`'s SDK, lets a 26.4 bot
join in online mode (`node upstream/check-online.mjs`). No pull request was needed.

### Let a plugin word the version refusal

A client of an unsupported version gets `multiplayer.disconnect.incompatible` from
`begin_login`, in login, where no plugin call reaches. A plugin that translates some versions
should be able to name the versions that can join, and point to a proxy for the rest. A
`login_refused` hook, or a refusal text set from the handshake call, would do.

**On `main`: done.** `connection_disconnect` in the handshake call refuses the client with the
plugin's own text. Checked with the probe (`upstream/probe/`): a 777 login gets the probe's
text. No pull request was needed.

### Fix the protocol number in the raw packet docs

`docs/plugins/raw-packets.md` says "Calcite speaks protocol 778, Minecraft 26.4" and shows
`protocol = [778]`. The source has `PROTOCOL_VERSION = 779`, and the loader refuses a plugin
whose list leaves 779 out.

**On `main`: done.** The page says 779.

### Upstream pull requests

None of the requests above needed one. Checking API 1.3 found one bug in it, which has a pull
request: a login the plugin speaks itself hangs when Calcite's login checks wait
([ellipog/calcite#1296](https://github.com/ellipog/calcite/pull/1296), `upstream/README.md`
item 1). The plugin does not use that call yet.

## For the harness owner

`plugin/check.mjs` builds Calcite's session bot patched to 778. If the harness grows a way to
build the bot for another protocol, the check should use it.
