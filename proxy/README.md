# refract-proxy

The standalone proxy: clients connect to it, it logs them in in their own version, logs them into
Calcite in the server's version with Velocity modern forwarding, and carries packets between the
two through the engine.

Every client goes through the engine, a 26.4.1 (779) client on Calcite's own protocol too: its
chain is one protocol long and forwards every packet as it came. Clients of 1.20.2 to 26.4 (764 to
778) log in and are carried through the steps to 779. The steps from 774 up are written, and
mineflayer clients of 1.21.11 (774) and 26.1 (775) play through the proxy (below); the steps below
774 are still stubs. Every other version is refused at login with a message that
says why, and its server list shows Calcite's version.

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
| `bridge.calx` | Configuration and play: the engine's `Translator`, for every client. |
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
| RSA | 764 to 777 | RSA-1024 `encryption_begin`, AES-CFB8 keyed with the shared secret, the server hash for `hasJoined`, `compress` takes effect at once, `success`, then `login_acknowledged` into configuration. From 766 the request ends with `shouldAuthenticate`; in 766 and 767 only, `success` ends with `strictErrorHandling`; in 776 and 777 (26.2, 26.3) it ends with a session UUID, the backend's | offline: a 1.21.4 bot logs in and configures, then fails in play on the stub steps (below); a scripted 776 and a scripted 777 client log in, configure and stay 10 s in play (below); online: unit-tested |
| none yet | 47 to 763 | not done, see below | refused at login |

Kicks: a login disconnect carries a JSON text component in every version; a configuration or play
disconnect carries JSON in 764 and NBT from 765 (`text.calx`).

### Logins before 1.20.2 (47 to 763)

Each is a module next to `login/client.calx` with the same `Act` interface. What they need:

- No configuration state: after `success` the client is in play. The engine already keeps a
  state per node of its chain, so a 763 client can be in play while a 764+ server configures; the
  host has to start the bridge in play on the client's side.
- `compress` takes effect at once, as in the RSA era.
- The hello changes (minecraft-data): before 1.19 (759) it is the name alone; 1.19 adds an
  optional chat signing key; 1.19.1 and 1.19.2 (760) carry the key and an optional UUID; 1.19.3
  to 1.20.1 (761 to 763) the name and an optional UUID; 764 on the name and a UUID.
- `success` changes: its UUID is a hyphenated string before 1.16 (735) and 16 bytes from 1.16 on,
  and it carries the profile's properties from 1.19 (759).
- 1.7 to 1.12's legacy server list ping (`0xFE`) is not answered.

## What was shown, and how

Words as in `docs/dev/AGENT_GUIDE.md`, "Reporting".

- **unit-tested**: every module (`calx test` on each file): the codec (framing across reads,
  compression, encryption switched on mid-read), the config, IDs, kick text, profiles and offline
  UUIDs, `hasJoined` URLs and answers, the Velocity answer (against one built with Python's
  `hmac`), both login machines in both eras with real packet bytes, the backend login, the status
  rewrite, the bridge and the handshake.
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
- **written, untested**: online mode against a session server, the login timeout, closing a side
  that falls behind, kicks in configuration and play when the backend goes away, the shutdown on
  a signal.

## Not done

- Logins before 1.20.2 (above).
- Play `login`'s `online_mode` (776 on) is the backend's, so behind Calcite in offline mode with
  forwarding a 26.2 or later client is told `false` even when the proxy checks players. What the
  client does with it is not known (the reference has the server jar only);
  `docs/dev/requests/steps-s775_777.md` asks the bridge for it.
- Play for clients below 1.21.11 (774): the steps below 774 are stubs.
- Online mode has never run against a session server.
- Transfers (intent 3) are treated as logins; cookies are not kept, and a backend's cookie
  request is answered with none.
- A side that falls behind is disconnected rather than slowed down.
- The status's `version.name` stays the server's.
