# refract-proxy

The standalone proxy: clients connect to it, it logs them in in their own version, logs them into
Calcite in the server's version with Velocity modern forwarding, and carries packets between the
two through the engine.

Today no chain of the engine reaches Calcite's protocol (779): 776 to 779 have no packet tables
(`docs/dev/requests/proxy.md`). So the only clients that can play through the proxy are 26.4.1
(779) clients, through its passthrough. Every other version is refused at login with a message
that says why, and its server list shows Calcite's version.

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
| `bridge.calx` | Configuration and play: the engine's `Translator` when the protocols differ, a passthrough when they are the same. |
| `ids.calx` | The IDs of the few packets the proxy reads or writes, by name, from the engine's tables, and for 778 and 779 from Calcite's. |
| `profile.calx`, `session.calx`, `text.calx` | Game profiles and offline UUIDs, the session server's `hasJoined`, kick messages in each version's form. |

Buffers are bounded: a frame is at most the engine's `MAX_FRAME`, a codec holds at most one
partial frame and one read, what the backend sends before the client is in configuration is held
up to `proxy.max-queued-bytes`, and a connection where more than that waits to be sent to either
side is closed.

## Login eras

| Era | Protocols | Login toward the client | State |
|---|---|---|---|
| X25519 | 778, 779 | `key` with a salt and the proxy's X25519 key; the client's `key` and signature; HKDF keys (adapted from Calcite's `src/auth/session.calx`); `apply_options` switches encryption on at `options_applied`; `setup_compression` takes effect after `login_acknowledged`; `login_finished` carries a session ID and options | offline: run with Calcite's 26.4.1 bot; online: unit-tested |
| RSA | 764 to 775 | RSA-1024 `encryption_begin`, AES-CFB8 keyed with the shared secret, the server hash for `hasJoined`, `compress` takes effect at once, `success`, then `login_acknowledged` into configuration. From 766 the request ends with `shouldAuthenticate`; in 766 and 767 only, `success` ends with `strictErrorHandling` | unit-tested; refused at login today, since no chain reaches 779 |
| none yet | 776, 777 | the RSA flow, but Refract has no packet data for these versions | refused at login |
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
- **Run against Calcite 26.4.1**, the harness's `backend` with forwarding, the proxy in front:
  - status pings at protocols 779, 765 and 47 through the proxy: each answered, 779's with its own
    protocol, 765 and 47 with the server's 779; pings echoed (a Python script);
  - an offline 779 login, scripted in Python: `setup_compression`, `login_finished` with the
    offline UUID, then Calcite's first configuration packets, compressed, through the
    passthrough. Calcite logged `UUID of player Probe is ...`, which it writes only for a profile
    a proxy forwarded and signed;
  - Calcite's own 26.4.1 protocol bot (`src/rig/session.calx`, the harness builds it), scenario
    `join`, through the proxy: login, configuration with the core pack, 128 chunks, a walk, chat
    (`<Bot> hello` in Calcite's log), an unknown command, leave, exit 0. This bot is not a real
    client, so this is not "verified end to end";
  - a 765 login, and the harness's `e2e` with a 1.21.4 mineflayer bot: refused with a login
    disconnect that names the missing data, which the bot read. `e2e` started the proxy with its
    own config file and flags;
  - no backend: status answers that the server can't be reached, and a login is kicked with
    "Lost connection to the server".
- **written, untested**: the engine path of the bridge with a real stream (no chain reaches 779),
  online mode against a session server, the login timeout, closing a side that falls behind,
  kicks in configuration and play when the backend goes away, the shutdown on a signal.

## Not done

- Logins before 1.20.2 (above), and 776 and 777.
- Online mode has never run against a session server.
- Transfers (intent 3) are treated as logins; cookies are not kept, and a backend's cookie
  request is answered with none.
- A side that falls behind is disconnected rather than slowed down.
- The status's `version.name` stays the server's.
