# What Calcite's plugin API allows

Checked against Calcite `main` at commit `29d55d1` (2026-12-19), protocol 779, Minecraft 26.4.1.
Sources: `docs/plugins/raw-packets.md`, `src/plugin/net_hooks.calx` (`interceptable`,
`intercept_next`, `sendable`, `out_denied`, `out_observed`, `out_rule`), `src/server/network.calx`
(`handshake`, `intention`, `begin_login`, `hello`) and `src/protocol/login.calx`.

## Summary

| Part of the protocol | What a plugin can do | What that means for translation |
|---|---|---|
| Handshake | Read and replace the body (`handshake_read`, `handshake_replace`) | A client that announces another protocol version can be let past `begin_login`'s version check by rewriting the version to the server's. |
| Status | Intercept and replace `status_response` | The server list can show the versions Refract accepts. |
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
whatever a plugin does. As a plugin, Refract can reach 26.4 (778) and 26.4.1 (779) today.

## What 778 to 779 changed

From Calcite commit `e2ec8b6` ("Update to Minecraft 26.4.1"):

- `set_game_rule` (serverbound play): a rule entry is now a registry ID (VarInt) and its value,
  where 778 sent the rule's identifier as a string.
- `minecraft:mod_list` custom payload: identifier and string length limits changed.
- Registry and data changes (data version 5136 to 5141).

The plugin agent must re-derive this list from the diff before relying on it.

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
