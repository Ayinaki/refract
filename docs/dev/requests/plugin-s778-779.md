# Requests from the plugin

Things the Calcite plugin (`plugin/`) found that Calcite could change. Nothing here has been sent
to the Calcite project. Checked against Calcite `29d55d1`.

## For Calcite

### Let a plugin say a connection speaks another version

A plugin can rewrite a 26.4 client's handshake to 779, but in online mode Calcite derives the
session keys from its own `PROTOCOL_VERSION` (`SessionKeys.derive` in `key_packet`,
`src/server/network.calx`), so the client and server keys differ and the login fails. A way for a
handshake interception to mark the connection with the client's real protocol, used for the key
derivation, would let 26.4 clients join in online mode too. It would also give later calls a
per-connection fact to read, which the net scope has no way to keep today: the heap is reset
after every call, and `data_read`, `data_write` and `config_read` are not in the net scope.

### Let a plugin word the version refusal

A client of an unsupported version gets `multiplayer.disconnect.incompatible` from
`begin_login`, in login, where no plugin call reaches. A plugin that translates some versions
should be able to name the versions that can join, and point to a proxy for the rest. A
`login_refused` hook, or a refusal text set from the handshake call, would do.

### Fix the protocol number in the raw packet docs

`docs/plugins/raw-packets.md` says "Calcite speaks protocol 778, Minecraft 26.4" and shows
`protocol = [778]`. The source has `PROTOCOL_VERSION = 779`, and the loader refuses a plugin
whose list leaves 779 out.

## For the harness owner

`plugin/check.mjs` builds Calcite's session bot patched to 778. If the harness grows a way to
build the bot for another protocol, the check should use it.
