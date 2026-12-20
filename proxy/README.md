# refract-proxy

The standalone proxy: clients connect to it, it logs them in in their own version, logs them into
Calcite in the server's version with Velocity modern forwarding, and carries packets between the
two through the engine.

Every client goes through the engine, a 26.4.1 (779) client on Calcite's own protocol too: its
chain is one protocol long and forwards every packet as it came. Clients of 1.20.2 to 26.4 (764 to
778) log in and are carried through the steps to 779; mineflayer clients of 1.21.5 to 26.1 (770 to
775) play through the proxy (`docs/dev/ROADMAP.md`, "End-to-end matrix"). Clients of 1.14.3 to
1.20.1 (490 to 763) log in and are in play while Calcite configures, and step `s763_764` carries
them on from there (below); a 1.20.1 client plays through it on vanilla 1.20.2 and 1.20.4
servers, and on Calcite once the steps from 1.20.4 to 1.21 are written. Every other version is refused at login
with a message that says why, and its server list shows Calcite's version: 1.8 to 1.14.2 (47 to
485) because no chain reaches them yet (minecraft-data has no packet names for 1.14.2).

## Build and run

```sh
calx build --release proxy/refract_proxy.calx -o build/refract-proxy.exe
build/refract-proxy.exe --config proxy.toml [--listen 127.0.0.1:25565] [--backend 127.0.0.1:25566]
```

`example.toml` shows every setting. The file has the layout the test harness writes
(`docs/dev/TESTING.md`, "The proxy's command line"); `--listen` and `--backend` win over it. In
`calcite.properties` set `velocity-forwarding=true` and `velocity-secret` to the file's
`backend.secret`, and keep Calcite's port closed to everyone but the proxy. The proxy refuses to
start while the secret is still the example's placeholder.

It runs until Ctrl+C or a termination signal, logs one line per connection event to standard
output, and flushes each line.

## How it is built

| Module | What it does |
|---|---|
| `refract_proxy.calx` | The command line. |
| `config.calx` | The TOML file. |
| `host.calx` | One thread, one `std.net` event loop for every connection, and per connection the state machine: handshake, then status, or login and then the bridge. |
| `codec.calx` | One side's stream: AES-128-CFB8, compression, framing (the engine's `refract.frame`). |
| `status.calx` | The server list ping: the backend's status with `version.protocol` set to the client's when the proxy can carry it; a pong from the proxy itself. |
| `login/client.calx` | The client's login, with the proxy as the server. No I/O: it gives `Act`s (`act.calx`) that the host carries out in order. |
| `login/era.calx`, `login/rsa.calx`, `login/x25519.calx` | What differs per login era, below. |
| `backend.calx` | The backend's login, with the proxy as the client: the handshake, the hello, the answer to Calcite's `velocity:player_info` query (`forwarding.calx`), compression, `login_acknowledged`. Also `forwarding = "none"`. |
| `bridge.calx` | Configuration and play: the engine's `Translator`, for every client, with each node of its chain in the state its end is in once both logins are over. |
| `ids.calx` | The IDs of the few packets the proxy reads or writes, by name, from the engine's tables. |
| `profile.calx`, `session.calx`, `text.calx` | Game profiles and offline UUIDs, the session server's `hasJoined`, kick messages in each version's form. |

Buffers are bounded: a frame is at most the engine's `MAX_FRAME`, a codec holds at most one
partial frame and one read, what the backend sends before the client is in configuration is held
up to `proxy.max-queued-bytes`, and a connection where more than that waits to be sent to either
side is closed.

## Login eras

| Era | Protocols | Login toward the client | State |
|---|---|---|---|
| X25519 | 778, 779 | `key` with a salt and the proxy's X25519 key; the client's `key` and signature; HKDF keys (adapted from Calcite's `src/auth/session.calx`); `apply_options` switches encryption on at `options_applied`; `setup_compression` takes effect after `login_acknowledged`; `login_finished` carries a session ID and options | offline: run with Calcite's 26.4.1 bot; online: unit-tested |
| RSA | 764 to 777 | RSA-1024 `encryption_begin`, AES-CFB8 keyed with the shared secret, the server hash for `hasJoined`, `compress` takes effect at once, `success`, then `login_acknowledged` into configuration. From 766 the request ends with `shouldAuthenticate`; in 766 and 767 only, `success` ends with `strictErrorHandling`; in 776 and 777 (26.2, 26.3) it ends with a session UUID, the backend's | offline: mineflayer clients of 1.21.5 to 26.1 play (below); a scripted 776 and a scripted 777 client log in, configure and stay 10 s in play (below); online: 1.20.2, 1.20.4, 1.21.4, 1.21.11 and 26.1 clients log in encrypted against the local session server, and unit-tested |
| Legacy | 47 to 763 but 485 | the RSA era's exchange without `shouldAuthenticate`; `compress` takes effect at once; `success` puts the client in play: no `login_acknowledged`, no configuration. The hello is the name alone before 759; 759 and 760 add an optional chat signing key, with which the client signs the verify token instead of sending it back (below); 760 to 763 end it with an optional UUID. `success` carries the UUID as a hyphenated string before 735 and as 16 bytes from 735, then the name, then the properties from 759 (below) | offline and online (local session server): 1.14.4, 1.15.2, 1.16.5, 1.17.1, 1.18.2, 1.19, 1.19.2, 1.19.3, 1.19.4 and 1.20.1 clients get `success` and are in play, 1.19 and 1.19.2 also with a signed verify token (below); 47 to 484 unit-tested only (refused before their login, no chain); online: unit-tested too, with real 1.8.8, 1.16.5, 1.19 and 1.19.2 encryption responses |
| none | 485 | minecraft-data has 1.14.2's packets by ID only | refused at login |

Kicks: a login disconnect carries a JSON text component in every version; a configuration or play
disconnect carries JSON in 764 and NBT from 765 (`text.calx`).

### Logins before 1.20.2 (47 to 763)

All the Legacy era, with the layouts `login/era.calx` lists from minecraft-data and the server
jars (1.8.9, 1.12.2, 1.15.2, 1.16.5, 1.19, 1.19.2, 1.19.3 and 1.20.1, read with `javap`):

- the hello is the name alone before 1.19 (759). 1.19 adds an optional chat signing key, 1.19.2
  (760) an optional UUID after it, and 1.19.3 (761) drops the key;
- `success`'s UUID is `UUID.toString()` before 1.16 (735) and 16 bytes from 735; properties come
  in 1.19 (759);
- login plugin messages (which only the backend's login uses) exist from 1.13 (393);
- the kicks the proxy writes itself use a translation key only where the client has it
  (`multiplayer.disconnect.unverified_username` and `authservers_down` from 1.12, 335;
  `invalid_player_data` from 1.17, 755), plain English text before.

In 1.19 and 1.19.2 (759, 760) a client with a chat signing key answers the encryption request
with a salt and its SHA256withRSA signature over the verify token followed by the salt (8 bytes,
big-endian), instead of the token encrypted. As the 1.19 server decides, a client that sent a key
must sign, and one that didn't must send the token back; anything else is kicked. The proxy
checks the signature with the key from the hello. It reads the key's expiry and Mojang's
signature of the key but checks neither: the key only proves that the response is the client's,
nothing after the login sees it (the backend gets the profile through forwarding, with no key),
and `hasJoined` still decides who the player is.
1.8 to 1.14.2 (47 to 485) log in on the same code, but are refused before their login starts,
because no chain crosses 1.14.2 (485), which has no packet names in minecraft-data. 1.7 to
1.12's legacy server list ping (`0xFE`) is not answered: those clients send it only when the
modern ping fails, and the proxy answers the modern ping in every version.

### Clients before 1.20.2: the start of play

A client before 1.20.2 has no configuration state: `success` puts it in play. Calcite (764 on)
configures after its own login. The proxy runs both logins itself and the engine sees none of
their packets, so:

1. The client's login ends with `compress` (if the proxy compresses), compression on at once, and
   `success` in the client's layout; `Act.Joined` follows at once. The backend's login has ended
   before that with the proxy's `login_acknowledged`, so the backend is in configuration.
2. The bridge (`bridge.calx`) builds the chain and puts every node from 764 on in configuration,
   both ways, and every node before 764 in play, both ways (`Translator.set_node_state`). The
   client's end of the chain is in play, the server's in configuration.
3. From then on every packet goes through the engine, as for every other client: the backend's
   configuration packets clientbound, the client's play packets serverbound, and what the engine
   gives is sent as it is. Backend packets that came before the client's login ended are held
   (up to `proxy.max-queued-bytes`) and go through first, in order.
4. The proxy answers nothing in configuration for the client: no keep-alive, ping,
   `finish_configuration`, known packs or resource pack answer. That, and folding the
   configuration into what a 1.20.1 client gets in play, is step `s763_764`'s.
5. The login timeout ends at `success`. A kick once bridged reaches the client as play's
   `kick_disconnect`, JSON text, because the client's end is in play.

The full contract for `s763_764`, what it receives in which state and what it must send, is in
`docs/dev/requests/proxy-login-47-763.md`. Until it is written, the configuration packets that
reach it are unhandled and dropped (the proxy logs each), Calcite never finishes configuring, and
the client waits in play without a `login` packet. Today the chain also stops earlier: `s765_766`
is a stub and drops Calcite's `select_known_packs`, so Calcite waits for an answer and sends no
registries.

## What was shown, and how

Words as in `docs/dev/AGENT_GUIDE.md`, "Reporting".

- **unit-tested**: every module (`calx test` on each file): the codec (framing across reads,
  compression, encryption switched on mid-read), the config, IDs, kick text, profiles and offline
  UUIDs, `hasJoined` URLs and answers, the Velocity answer (against one built with Python's
  `hmac`), the login machines in every era with real packet bytes (the Legacy era's hello,
  `compress` and `success` as minecraft-protocol 1.68.0 serializes them for 1.8.8, 1.16.5, 1.19,
  1.19.3 and 1.20.1, and the hellos and encryption responses its 1.8.8, 1.16.5, 1.19 and 1.19.2
  clients sent to a fixed test key, signed and not; a forged signature, a key from another
  client, and a response that signs or doesn't against the hello are kicked),
  the backend login, the status rewrite, the bridge (a 1.20.1 chain starts with its nodes before
  764 in play and the rest in configuration) and the handshake.
- **Logins of 1.19.3, 1.19.4 and 1.20.1 (761 to 763)**, with the harness's `login-probe`
  (`docs/dev/TESTING.md`) against Calcite 26.4.1 with forwarding, the proxy at compression
  threshold 256, minecraft-protocol 1.68.0 clients: each server list ping answered with the
  client's own protocol; each client got `compress` 256 and `success` (its offline UUID, its
  name, no properties) and went from login to play, and the proxy logged it as joined. With
  `--online`, the same with encryption on before `success` and a `hasJoined` request per client
  at the local session server. The 1.20.1 mineflayer bot of `e2e` shows the same in its trace,
  then times out waiting for play's `login`: what comes after is `s763_764`'s, and the steps
  between 1.20.4 and 1.21 are still stubs.
- **A 1.20.1 client playing**: the proxy with `forwarding = "none"` in front of vanilla 1.20.2
  (backend protocol 764) and vanilla 1.20.4 (765) servers, offline, compression 256: the harness's
  mineflayer 1.20.1 bot (`bin/bot.js`) passed login, spawn, chunks, move, chat, blocks,
  inventory, explore, stay and leave on both, with no parse or handler errors; so did 1.20.2 and
  1.20.4 bots. That is the proxy's contract with `s763_764` (`docs/dev/requests/proxy-login-47-763.md`)
  shown with a real configuring server.
- **Logins of 1.14.4, 1.15.2, 1.16.5, 1.17.1 and 1.18.2 (498 to 758)**, the same way, offline and
  with `--online`: each ping answered with the client's protocol, `compress` 256, `success` in the
  client's layout, login to play, a `hasJoined` request per client online. 1.8.9 and 1.12.2
  clients, the same run: the ping shows 779 and the login is refused with "there are no packet
  names for protocol 485 (1.14.2)". Their login was not shown with a real client.
- **Logins of 1.19 and 1.19.2 (759, 760)**, the same way, offline, with `--online`, and with
  `--online --signed-key` (each client has a chat signing key of its own and signs the verify
  token): each ping answered with the client's protocol, `compress` 256, `success` with no
  properties, login to play, encryption on and a `hasJoined` request per client online.
- **Online mode of 1.20.2 to 26.1 (764 to 775)** the same way: 1.20.2, 1.20.4, 1.21.4, 1.21.11 and
  26.1 clients logged in encrypted, against the local session server.
- **verified end to end**: mineflayer 4.39.1 clients of 1.21.11 (774) and 26.1 (775), with the
  harness's `refract-e2e` (`docs/dev/TESTING.md`): offline login, configuration, chunks, a walk,
  chat, a block broken and one placed, an inventory click, entities, a chest opened, weather and
  time, a sprint into new chunks, 20 s idle with keep-alives, leaving;
  every packet between the proxy and Calcite parsed as 26.4.1's. The session is in
  `docs/dev/ROADMAP.md`, "End-to-end matrix".
- **Run against Calcite 26.4.1**, the harness's `backend` with forwarding, the proxy in front,
  with every client going through the engine:
  - Calcite's own 26.4.1 protocol bot (`src/rig/session.calx`, the harness builds it), scenario
    `join`: login, configuration with the core pack, 128 chunks, a walk, chat (`<Bot> hello` in
    Calcite's log), an unknown command, leave, exit 0; Calcite logged `UUID of player Bot is ...`,
    which it writes only for a profile a proxy forwarded and signed. This bot is not a real
    client, so this is not "verified end to end";
  - the harness's `e2e` with a 1.21.4 (769) mineflayer bot: it logs in, gets through
    configuration (the chain drops one unhandled packet there, 26.3's `post_effects`), and fails
    at play's first packet, `login`, which arrives in 26.4.1's layout: the steps that change it
    (`s777_778`, `s776_777`, `s775_776`) are stubs. Every play packet whose layout changed after
    1.21.4 fails the same way;
  - before the engine had tables for 776 to 779, with the proxy's own passthrough for 779: status
    pings at protocols 779, 765 and 47, each answered, pings echoed; an offline 779 login scripted
    in Python; and no backend: status answers that the server can't be reached, and a login is
    kicked with "Lost connection to the server".
  - a scripted offline client of 26.2 (776) and one of 26.3 (777), in Python, against Calcite
    26.4.1 with forwarding and the proxy at compression threshold 256: each got `compress` and
    `success` ending in a session UUID (Calcite's for that login), acknowledged, answered
    configuration (known packs, finish), and stayed 10 s in play answering keep-alives,
    teleports and chunk batches: 190 play packets for 776, 247 for 777, no kick; Calcite logged
    `UUID of player Bot776` and `Bot777`. The script reads frames and the fields it answers,
    nothing else, so the play packets' layouts were not checked here (the steps' harness runs
    check those);
- **written, untested**: online mode against Mojang's session server, the login timeout, closing a side
  that falls behind, kicks in configuration and play when the backend goes away, the shutdown on
  a signal.

## Not done

- Clients of 1.8 to 1.14.2 (47 to 485): no chain crosses 1.14.2 (above).
- The legacy server list ping (`0xFE`) of 1.7 to 1.12 (above).
- Play for clients before 1.20.2 on Calcite: steps `s765_766` and `s766_767` are stubs, so
  Calcite's configuration doesn't reach `s763_764` yet (above).
- Play `login`'s `online_mode` (776 on) is the backend's, so behind Calcite in offline mode with
  forwarding a 26.2 or later client is told `false` even when the proxy checks players. What the
  client does with it is not known (the reference has the server jar only);
  `docs/dev/requests/steps-s775_777.md` asks the bridge for it.
- Play for clients below 1.21.11 (774): the steps below 774 are stubs.
- Online mode has never run against Mojang's session server, only against the harness's local one.
- Transfers (intent 3) are treated as logins; cookies are not kept, and a backend's cookie
  request is answered with none.
- A side that falls behind is disconnected rather than slowed down.
- The status's `version.name` stays the server's.
