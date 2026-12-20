# What Calcite's plugin API allows

Checked against Calcite `main` at commit `29d55d1` (2026-12-19), protocol 779, Minecraft 26.4.1.
Sources: `docs/plugins/raw-packets.md`, `src/plugin/net_hooks.calx` (`interceptable`,
`intercept_next`, `sendable`, `out_denied`, `out_observed`, `out_rule`), `src/server/network.calx`
(`handshake`, `intention`, `begin_login`, `hello`), `src/protocol/login.calx`,
`src/auth/session.calx`, `src/plugin/loader.calx` and `src/plugin/native.calx`.

Rechecked for the plugin (`plugin/`) against the same commit, and against the server binary in
`$REF/calcite-server/` with the plugin loaded (`plugin/check.mjs`). The table and the
observe-only list hold. What changed in this file: the plugin needs offline mode or Velocity
forwarding (below), the status response can be changed per connection, a plugin keeps no state
between calls in the net scope, and how a plugin gets loaded.

## Calcite `main` has moved past this file

Everything below describes Calcite at `29d55d1`, which is the commit the plugin is built and
tested against (`plugin/get-sdk.sh`) and the build in `$REF/calcite-server/`. It is still true
for Refract's `main`.

It is no longer true for Calcite's `main`. Plugin API 1.3 (Calcite #1263, merged 2026-12-20)
lifts every limit in the summary table. Checked at `05aaf2bd`, with a probe plugin and a 26.4
bot against a real server (`upstream/README.md` says what was run):

| Limit below | On Calcite `main` |
|---|---|
| Login: nothing | A plugin claims a connection at the handshake (`connection_translate`) and, with `TRANSLATE_FLAG_OWN_LOGIN`, speaks the login itself: `connection_set_encryption`, `connection_set_compression`, `connection_login_complete`. One bug, with a pull request open: `upstream/README.md`, item 1 |
| Online mode: keys from Calcite's own protocol number | The keys are derived from the protocol the client announced. A 26.4 client joins in online mode through the plugin as it is |
| Serverbound: the server's ID, same packet type, no injection | A claimed connection's frames come as `CALL_KIND_FRAME` calls before Calcite reads them. `frame_replace` changes ID and body, `frame_emit` adds frames in either direction |
| Clientbound observe-only packets | A claimed connection's translator is handed every frame Calcite sends, after encoding, and may replace or drop any of them |
| `registry_remap` one-to-one | `registry_remap_fallback` maps many server IDs to one client ID. Not tried here |
| The version refusal can't be worded | `connection_disconnect` in the handshake call refuses with the plugin's own text |
| Nothing kept between calls in the net scope | `connection_state_read` and `connection_state_write` keep up to 256 KiB per connection, and `config_read` works in a net call. The heap is still reset after every call |
| The raw packet docs say 778 | They say 779 |

What is still missing on `main` is in `upstream/README.md` ("What is left") and
`upstream/PROPOSAL.md`. When the plugin moves to API 1.3, change the pinned commit and rewrite
this file against it.

## Summary

| Part of the protocol | What a plugin can do | What that means for translation |
|---|---|---|
| Handshake | Read and replace the body (`handshake_read`, `handshake_replace`) | A client that announces another protocol version can be let past `begin_login`'s version check by rewriting the version to the server's. |
| Status | Intercept and replace `status_response`, and turn the interception on for one connection from its handshake call (`packet_intercept_for`) | The server list can show the versions Refract accepts, with a different answer per client version. The `status_ping` event can't change the protocol number. |
| Login | Nothing. `packet_intercept` and `packet_send` return `unsupported` in login | The client's login must already be wire-compatible with the server's. |
| Serverbound configuration and play | Intercept by the packet's ID **in the server's version**. Replace the body only with one that reads as the **same** packet type. Cancel. No call injects a serverbound packet | A client whose packet IDs differ from the server's cannot be remapped. |
| Clientbound configuration and play | Replace or cancel most packets, send new ones with `packet_send` | Most clientbound translation is possible. |
| Clientbound, observe-only | `registry_data`, `update_tags`, `update_enabled_features`, play `login`, `respawn`, `commands`, `player_position`, `game_event`, `player_chat` and more (full list in `out_observed`) | A version where any of these changed format cannot be translated. |
| Registries | `registry_remap` per connection, but the mapping must be one-to-one | "New block shows as stone" fallbacks cannot use it. They must rewrite the packets. |

## Login is the hard wall

26.4 (protocol 778) replaced the login flow:

| | 26.3 (777) | 26.4 (778) and later |
|---|---|---|
| Serverbound | `hello`, `key`, `custom_query_answer`, `login_acknowledged`, `cookie_response` | adds `options_applied` |
| Clientbound | `login_disconnect`, `hello`, `login_finished`, `login_compression`, `custom_query`, `cookie_request` | `login_disconnect`, `key`, `login_finished`, `setup_compression`, `custom_query`, `cookie_request`, `apply_options` |
| Encryption | RSA key exchange, AES-CFB8 | X25519, HKDF-SHA256, per-direction AES-128-CFB8 |
| `login_finished` | profile, session ID | profile plus an options byte (deferred compression) |

So a client older than 26.4 cannot get through login on Calcite, in online or offline mode,
whatever a plugin does. As a plugin, Refract can reach 26.4 (778) and 26.4.1 (779) today, but
only with `online-mode=false` or behind a Velocity proxy (`velocity-forwarding`):

- In online mode, Calcite derives the session keys from its own `PROTOCOL_VERSION`
  (`SessionKeys.derive(PROTOCOL_VERSION, ...)` in `src/server/network.calx`), which binds the
  version into the HKDF info and the integrity digest. A 26.4 client derives them from 778, so
  the two sides end up with different keys even after the plugin rewrites the handshake, and the
  login fails. The plugin can't reach login to change this. (Read from the source; no
  online-mode login was tried.)
- In offline mode there is no key exchange. Behind Velocity, Calcite asks the proxy who the
  player is (`hello`, `LoginState.Forwarding`) instead of exchanging keys, and the proxy's own
  login with the client is the encrypted one. Neither needs the version to match.

Calcite's refusal of other versions (`multiplayer.disconnect.incompatible`) comes from
`begin_login`, in login, so a plugin can't change its text. The server list is the only place a
plugin can tell such a player which versions can join.

## What 778 to 779 changed

From Calcite commit `e2ec8b6` ("Update to Minecraft 26.4.1"), re-derived for the plugin from
`docs/steps/diff/s778_779.md` and `docs/steps/mappings/s778_779.md`:

- `set_game_rule` (serverbound play) is the only packet whose layout changed: a rule entry is now
  an ID in the built-in game rule table (VarInt) and a value of at most 64 characters, where 778
  sent the rule's identifier and its value as strings. Calcite reads the ID against a fixed
  table (`builtin_entries(66)`, 59 rules), not one a data pack can grow.
- `minecraft:mod_list` custom payload: the layout is the same, but 779 caps a mod's identifier at
  256 characters and a property's at 64, where 778 allowed 32767.
- Every packet keeps its ID in every state and both directions
  (`plugin/translate.calx`, `both_versions_number_their_packets_alike`), and every registry the
  mappings cover keeps every ID. So the serverbound rule above (replace only with the same
  packet type) costs nothing here: step s778_779 needs no new IDs.

## What a plugin has between calls

- The host resets a plugin's heap after every call, so nothing a call builds outlives it.
- `data_read` and `data_write` (and the SDK's `remember` and `recall`) are not in the net scope,
  and `config_read` works only in region and global scope.
- The registration slots (`std.registration`, 256 `i64`s) are written only during load and read
  in every call. They hold the plugin's subscriptions.

So a packet call can't know which connections are 26.4 clients. A packet whose two forms differ
is told apart by its shape, and a handshake call can only act on that connection then, such as
turning a status interception on for it.

## How a plugin gets loaded

- A source plugin is built `--safe-only`, with only `calcite.abi` (the SDK's glue) allowed to use
  `unsafe` and `extern`. A library built with `--allow-unsafe` is stamped `trusted_required`, and
  Calcite refuses it unless the operator lists it in `trusted-plugins`. So the engine and the
  plugin are safe-only.
- At `29d55d1`, an unlisted prebuilt native plugin loads by default (#1189,
  "Load prebuilt plugins without a trusted-plugins entry by default"), unless the operator sets
  `require-trusted-plugins=true`. The binary in `$REF/calcite-server/` predates that change and
  refuses it ("opening a prebuilt native library can run code; add its ID to trusted-plugins"),
  so `plugin/check.mjs --trusted` lists it there.
- `raw_packets` is never granted on request: the operator grants it in
  `plugins/capabilities.toml` (`[plugins.refract]`, `grant = ["raw_packets"]`), or lists the
  plugin in `trusted-plugins`.
- `plugin.toml` must list the server's protocol (`protocol = [779]`), or the raw packet calls
  fail with `unsupported`. Calcite's `docs/plugins/raw-packets.md` still says "Calcite speaks
  protocol 778" and shows `protocol = [778]`; the source has `PROTOCOL_VERSION = 779`, and a
  plugin listing only 778 is refused.

## What a full in-process translator would need from Calcite

This is the starting point for `upstream/PROPOSAL.md`:

1. A way to own a connection's byte stream in login, or a login provider that speaks for the
   client (the existing `auth` provider decides offline logins but does not change the wire).
2. Serverbound re-identification: replace an intercepted packet with a packet of another ID, or
   inject a serverbound packet.
3. Replacement rights on the observe-only clientbound packets for connections a translator has
   claimed, with the translator responsible for keeping Calcite's own copy of that state valid.
4. A per-connection flag set at the handshake ("this connection is translated, client protocol
   N") that the rest of the host can read.

The simplest shape for all four is one hook: a plugin claims a connection at the handshake and
from then on receives and returns raw frames in both directions, before Calcite decodes and after
it encodes. That is what the proxy already does out of process.
