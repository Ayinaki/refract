# Testing

The Node harness in `tests/harness/` answers two questions without a human:

1. **Is this translated packet a valid packet of the client's version?** `validate` parses a
   packet stream with minecraft-protocol's codecs for that version and fails any packet that
   doesn't parse or leaves bytes over.
2. **Can a real client of version X join Calcite 26.4.1 through the proxy and play?** `e2e`
   starts Calcite, starts the proxy in front of it and runs a mineflayer bot of version X through
   it. `refract-e2e` builds Refract's proxy and does that for each client version Refract can
   carry today: the repeatable end-to-end run.

`fixtures` and `capture` make the packet streams the first question needs. `backend`, `bot`, the
tap and the port allocator are the parts `e2e` is built from, and work on their own too.

Everything is Node (24 or newer), and runs on Windows and Linux.

## Setup

```sh
cd tests/harness
npm ci
```

Dependencies are pinned in `package.json` and `package-lock.json`. Tools that start Calcite or
build Calcite's protocol bot need the reference folder: set `REF` to it (AGENT_GUIDE.md, "Reference
material"), or point at the pieces directly:

| Variable | What it points at | Default |
|---|---|---|
| `REF` | The reference folder | none |
| `REFRACT_CALCITE` | The Calcite executable | `$REF/calcite-server/calcite/calcite[.exe]` |
| `REFRACT_SESSION_BOT` | A built Calcite protocol bot (see `capture`) | built once into `tests/harness/.cache/` |
| `REFRACT_SUPPLEMENT_DIR` | Version data for versions minecraft-data lacks | `data/supplement/pc` |
| `REFRACT_TASK` or `REFRACT_PORT_SLOT` | The port range to use | none |
| `REFRACT_HARNESS_CACHE` | Downloads and build output | `tests/harness/.cache` |

Every command prints its usage with `--help`. Commands that start servers need `--task <name>`
or `--slot <n>` (see "Ports").

```sh
npm test            # unit tests, a few seconds, no network, no servers
npm run selftest    # proves the whole harness against servers it can talk to today, about 45 s
```

## Typical use: schema-check a step

```sh
calx build --release tools/xlate/xlate.calx -o build/xlate      # build/xlate.exe on Windows
cd tests/harness
node bin/fixtures.js --version 107 --state play --bound clientbound --out ../../build/hi.bin
../../build/xlate --server 107 --client 47 --state play --bound clientbound < ../../build/hi.bin > ../../build/lo.bin
node bin/validate.js --version 47 --state play --bound clientbound --input ../../build/lo.bin --summary
```

Exit status 0 from `validate` means every packet the step produced is a whole, valid packet of
the client's version: the step is **schema-checked** for that state and bound (AGENT_GUIDE.md,
"Reporting"). With the step stubs as merged, 1.21.11 to 1.21.10 passes all 139 synthesized play
clientbound packets, and 1.9 to 1.8 fails 16 of 69: the work still to do.

## Ports

Many tasks run tests on one machine at once, so each gets its own ports. A task name (any
string, such as `steps/s047-107`) or a slot number picks a slot; a slot is 10 consecutive
ports, from 30000 up to 48999. That stays below 49152, where Windows and most Linux systems hand
out ephemeral ports, and never touches 25565.

| Port | Role |
|---|---|
| base | The backend server |
| base + 1 | The proxy |
| base + 2 | `e2e`'s tap between the proxy and Calcite |
| base + 3 to base + 9 | Spare, for anything else a test starts |

```sh
node bin/ports.js --task steps/s047-107 --check
```

prints the slot and ports, and with `--check` whether each is free. Every tool that starts a
server checks its ports first and stops with an error naming each port that is taken. Two tasks
with the same name collide on purpose; two different names collide by chance about once in 1,900,
and the error says to pick another name or `--slot`.

## validate

```sh
node bin/validate.js --version 779 --state play --bound clientbound --input out.bin
xlate ... < in.bin | node bin/validate.js --version 47 --state play --bound clientbound
```

Reads a stream in `xlate`'s framing (VarInt length, VarInt packet ID, body; no compression),
from `--input` or standard input. Parses each packet with minecraft-protocol's codecs for that
version, state and bound, and prints a JSON report:

```json
{
  "version": { "protocol": 47, "gameVersion": "1.8.9", "source": "minecraft-data", "data": "1.8.8" },
  "state": "play", "bound": "clientbound",
  "total": 3, "passed": 2, "failed": 1, "framingError": null, "ok": false,
  "packets": [
    { "index": 0, "offset": 0, "id": 0, "name": "keep_alive", "size": 2, "parsed": true, "consumed": true, "ok": true, "error": null },
    { "index": 1, "offset": 3, "id": 0, "name": "keep_alive", "size": 3, "parsed": true, "consumed": false, "ok": false, "error": "1 trailing bytes after 1 body bytes read" }
  ]
}
```

- A packet passes only if it parsed **and** every byte was consumed. Trailing bytes fail.
- An ID the version doesn't have in that state fails, naming the ID.
- A broken frame (a length running past the end) is reported in `framingError`, after the
  packets before it.
- `--summary` leaves passing packets out; `--data` adds each packet's parsed fields.
- Exit status: 0 all passed, 1 something failed, 2 usage error or no data for the version.

**Version data.** `--version` takes a protocol number or a game version. Data comes from
minecraft-data (pinned in `package.json`) when it has the version, and otherwise from
`data/supplement/pc/<version>/protocol.json` in the repository, in minecraft-data's layout. A
supplement folder is matched to a protocol by its `version.json` (`{"version": 779, ...}`), or by
its name as a game version. `--prefer-supplement` reads the supplement even where minecraft-data
has the version. `node bin/fixtures.js --list` shows where each protocol's data comes from.

Today minecraft-data covers 47 of the 52 release protocols. 108 (1.9.1) is read from
minecraft-data's `1.9.1-pre2` folder, which carries protocol 108. 776 (26.2), 777 (26.3),
778 (26.4) and 779 (26.4.1) are read from `data/supplement/pc`. So is 485 (1.14.2), whose folder
is a copy of 1.14.1's `protocol.json` (`version.json` says `derivedFrom`, and
data/supplement/README.md has the evidence). Every release protocol has data.

`login-probe` and other tools that need a minecraft-protocol *client* for 485 use
`clientLibrary(485)` from `lib/versions.js`: the 1.14.1 client announcing protocol 485. There is no
real 1.14.2 client library, and a report says "1.14.1 announcing 485".

**What it proves:** that a packet has exactly the layout minecraft-data gives for that packet
name, version, state and bound. It doesn't prove that field values make sense: an out-of-range
block state or an item ID the version lacks parses fine.

## fixtures

```sh
node bin/fixtures.js --version 1.12.2 --state play --bound clientbound
node bin/fixtures.js --all            # every version, state and bound with data, about 5 s
node bin/fixtures.js --list
```

Writes `tests/fixtures/<protocol>/gen/<state>-<bound>.<source>.bin` and a manifest beside it
(`.json`) listing every packet's name, ID, size and source. `gen/` is gitignored: generated
streams are rebuilt on demand, and the same arguments give the same bytes.

`--source` picks the packets:

| Source | Packets |
|---|---|
| `auto` (default) | Real packets (captures, then recordings), then one synthesized packet for each packet type they don't cover |
| `real` | Captures and recordings only |
| `capture` | The committed captures in `tests/fixtures/<protocol>/capture/` |
| `recorded` | PrismarineJS/minecraft-packets recordings |
| `synth` | Synthesized packets only, one per type (`--per-packet n` for more) |

Synthesized packets that move the connection to another state (play's `start_configuration`,
configuration's `finish_configuration`, login's `success`; serverbound `set_protocol`,
`login_acknowledged`, `finish_configuration`, `configuration_acknowledged`) come last, since
`xlate` follows them and would read every packet after one in the new state. Real packets keep
their order.

Every packet is validated before it is written. A real packet that doesn't parse is left out and
listed in the manifest's `rejected`; a type that couldn't be synthesized is listed in
`synthFailures`, and the exit status is 1.

**Recorded packets.** [PrismarineJS/minecraft-packets](https://github.com/PrismarineJS/minecraft-packets)
(MIT; npm `minecraft-packets@1.9.0`) holds packets recorded from vanilla servers with mineflayer.
It covers 16 versions, **play state, clientbound only**: 1.8.8, 1.9.4, 1.10.2, 1.11.2, 1.12.2,
1.13.2, 1.14.4, 1.15.2, 1.16.5, 1.17.1, 1.18.2, 1.19, 1.19.2, 1.19.3, 1.19.4 and 1.20.1
(protocols 47, 110, 210, 316, 340, 404, 498, 578, 754, 756, 758, 759, 760, 761, 762, 763), about
55 to 68 packet types each and 190 to 230 packets. It's fetched into the harness cache the first
time it's needed (`--fetch` does only that), and only the raw packets are kept (12 MB). Every one
of its packets passes `validate`.

**Synthesized packets.** For every packet type in the schema, a seeded generator walks the
protodef type and makes a value: small numbers, short strings, arrays of 0 to 3 elements, a
switch's discriminator chosen from the switch's own cases, counts set from the arrays they count.
The value is serialized with the same codecs `validate` uses and parsed back; only a packet that
parses back completely is kept. All packet types of every protocol with data
synthesize this way. The generator is deterministic: the same `--seed` gives the same bytes on
any machine. Synthesized packets are **structurally valid and semantically random**: IDs need not
name real blocks, a chat string need not be valid JSON. They test a translator's handling of
layout, not of meaning, and a translator may rightly reject one whose values make no sense.

**Committed fixtures.** Only the 26.4.1 capture (`tests/fixtures/779/capture/`, about 160 KB plus
its manifest) is committed: it can't be made on a machine without Calcite, and it's the only real
input for the newest version. Everything else comes back with `fixtures`.

## capture

```sh
node bin/capture.js --task tests-harness
```

Records real clientbound 26.4.1 traffic from Calcite. mineflayer can't speak 26.4.1, but
Calcite's oracle rig has a protocol bot, `src/rig/session.calx` (MIT), which joins as a 26.4.1
client and writes down every packet the server sends. `capture`:

1. builds the bot once from `$REF/calcite` into `tests/harness/.cache/calcite-session/` (it
   copies the sources first, so nothing is written into `$REF`; about 10 s with `calx`);
2. starts Calcite (offline, no forwarding), and from its console puts a cow, a sheep, an armor
   stand, a dropped item, an experience orb, a chest and a sign near spawn;
3. runs the bot's `join` scenario: login, configuration with vanilla's core pack, its view's
   chunks, a walk into the next chunk, chat, an unknown command, leave. While it plays, the
   console sets blocks, fills a row, says something, starts rain, sets the time and summons a
   chicken;
4. converts the bot's record into `xlate` framing, one file per state:
   `tests/fixtures/779/capture/{login,configuration,play}-clientbound.bin`, keeping the first 9
   chunk packets (`--max-chunks`), and writes `capture.json`: each packet's state, ID, size and
   vanilla name, the console commands, and counts by name.

The committed capture has 34 `registry_data`, `update_tags`, the `login` packet, 9
`level_chunk_with_light`, 6 `add_entity`, entity data, moves and motion, block and section
updates, `system_chat`, `player_chat`, `disguised_chat`, `take_item_entity`, `container_set_content`
and more: 835 packets across 56 names. Names in `capture.json` are vanilla's registry names
(from Calcite's `src/protocol/ids.calx`), not minecraft-data's. Only clientbound packets are
recorded. The bot's record is the server's packets as sent, decompressed.

The 26.4.1 capture is schema-checked by `validate` against `data/supplement/pc/26.4.1`.

## backend

```sh
node bin/backend.js --task tests-harness --forwarding --seconds 60
```

Starts Calcite 26.4.1 from `$REF/calcite-server/calcite` in a fresh folder under the system's
temp folder, and prints one JSON line when it's ready:
`{"ready":true,"host":"127.0.0.1","port":42990,"dir":"...","secret":"..."}`.

| Setting | Value |
|---|---|
| Address | `127.0.0.1`, the task's backend port |
| Mode | `online-mode=false`, `enforce-secure-profile=false` |
| World | flat, `{"layers":[bedrock 1, dirt 2, grass_block 1],"biome":"minecraft:plains"}`, seed `refract`, no structures; the bot stands at y = -60 |
| Game | `difficulty=peaceful`, `gamemode=survival` (`--gamemode creative`), `spawn-protection=0`, view and simulation distance 4 |
| Calcite | `heartbeat=false`, `auto-update=off`, `auto-upgrade=false`, `language=en` |
| Forwarding | `--forwarding` (random secret) or `--forwarding-secret <s>`: `velocity-forwarding=true`, `velocity-secret` |

- **EULA.** The tool writes `eula=true` into the throwaway folder, as Calcite's own rig does for
  its scratch servers. Running it means accepting [Minecraft's EULA](https://aka.ms/MinecraftEULA)
  for that test server.
- **Ready** is Calcite's vanilla `Done (…s)!` line followed by the port accepting connections.
  It takes about 0.3 s. The first start downloads 5.7 MB of vanilla data from Mojang, which is
  then kept in `tests/harness/.cache/calcite-cache/` and copied into each new folder.
- **Log.** Everything Calcite prints is in `harness-backend.log` in its folder; `--log <file>`
  copies it out before the folder is removed.
- **Cleanup.** On `--seconds`, Ctrl+C, SIGTERM, or the harness exiting or throwing, it sends
  `stop`, waits up to 30 s, kills the process tree if it's still there, and removes the folder
  (`--keep` keeps it).
- **Forwarding.** With forwarding on, Calcite answers a client's login with a
  `velocity:player_info` query and lets the client in only with an answer signed with the secret.
  `selftest` checks this with Calcite's protocol bot.

## bot

```sh
node bin/bot.js --port 42991 --version 1.12.2
```

Joins with mineflayer, offline, as `RefractBot` (`--username`), and runs these stages, each with
a timeout (`--timeout`, default 20 s). A stage that fails stops the rest, which are reported as
skipped.

| Stage | Passes when |
|---|---|
| login | The server's play `login` packet arrives |
| spawn | The bot has a position |
| chunks | Chunk columns around spawn are loaded and the block under the bot is known |
| move | The bot walks east and ends at least 2 blocks from where it started, after 1.5 s for the server to pull it back |
| chat | A message with a random token is sent and comes back from the server |
| blocks | The bot breaks the block 2 east of its feet and sees the block update, then puts dirt in its hotbar the way the creative menu does, places it there and sees the block update |
| inventory | The bot moves the item from its hotbar to slot 9 with a window click, and after 1 s the slot still holds it and the old slot is empty |
| entities | The server's console summons a cow, a sheep (orange, no AI), an armor stand with a name and a dropped stack of 3 diamonds around the bot; each reaches it as an entity of its own type within 12 blocks, and the item's metadata shows 3 diamond |
| container | The console puts a chest holding 5 emeralds in slot 0 two blocks north of the bot; the bot sees the block update, opens the chest, finds a 27-slot window with 5 emerald in slot 0 and closes it; the console then removes the chest |
| weather | The console starts rain and sets the time to 13000: the bot sees the rain start and its time of day reach 13000 |
| sign | The console sets an oak sign reading `refract` / `sign test` two blocks south-east of the bot; its block entity data reaches the bot and the sign's front reads those two lines; the console then removes it |
| tablist | The tab list has an entry for the bot, in creative; the console sets the bot to survival, and both the tab list entry and the bot's own game mode change |
| damage | The console deals the bot 10 `generic` damage: its health falls by at least 8 (peaceful may heal one point before the update) and the server's hurt reaches it as its own entity hurt |
| death | The console kills the bot: it sees its death, asks to respawn (mineflayer does that by itself), gets the respawn and is alive with 20 health on loaded ground; the console then sets it back to creative |
| dimension | `calcite dimension` takes the bot to the End and back, as a portal would: each trip comes as a respawn into the right dimension, then a position, and the block under the bot is loaded and solid (the End's obsidian platform, then the overworld's grass at spawn) |
| explore | The bot sprints at least 32 blocks north, out of the chunks it joined in; the server moves its view at least once (`update_view_position`), and at the end the block under the bot is loaded and solid |
| stay | The bot idles for `--stay` ms (default 20 s) and stays connected; a stay of 16 s or more must see at least one keep-alive (vanilla and Calcite send one every 15 s), which mineflayer answers |
| leave | The bot quits and its connection closes without a kick |

`blocks` and `inventory` need **creative mode**, which `e2e` sets on the backend. `entities`,
`container`, `weather`, `sign`, `tablist`, `damage`, `death` and `dimension` need the server's
console (`runBot`'s `console` option, which `e2e` gives it for Calcite; `dimension` uses Calcite's
own `calcite dimension`); without one they're left out, so against flying-squid the bot runs the
other stages. `tablist` leaves the bot in survival for `damage` and `death`, and `death` sets it
back to creative. The bot listens for `spawn` from the moment it connects: the server's first health update, which makes mineflayer
emit it, may come before the `login` stage has finished.

`--trace <file>` writes one line per packet the bot sends (`C>S`) or receives (`S>C`): time in
ms, state, minecraft-protocol's name and the fields, shortened (chunks, registries, tags,
commands, recipes and light without fields). It shows the client's side of a failure: which
packet came last before a kick, or what the bot sent twice.

**Parse errors.** minecraft-protocol only prints trailing bytes and partial reads to the console,
so the bot wraps its parser and records every one: kind, state, packet ID and name, size, bytes
read. Errors thrown while mineflayer handles a packet are recorded too, with the packet name, and
so are the errors mineflayer catches itself and reports as bot errors (a chunk it can't decode,
an update for a scoreboard objective it doesn't know); the socket's own errors are not. Any of
either fails the stage it happened in and the run. The JSON
report has `client`, `server`, `stages` (each with `ok`, `ms`, `error`, `detail`),
`parseErrors`, `handlerErrors`, `kicked` and `ended`. Exit status 0 only if everything passed.

## e2e

```sh
node bin/e2e.js --client 1.12.2 --proxy ../../build/refract-proxy.exe --task proxy/core
```

1. Takes the task's ports and checks they're free.
2. Starts Calcite (as `backend`, creative, Velocity forwarding with a fresh secret).
3. Starts the **tap** on base + 2: a relay between the proxy and Calcite that parses every packet
   either way with 26.4.1's schema (`data/supplement/pc/26.4.1`, as `validate` does) and copies
   the bytes on untouched. It follows the connection's states and compression as vanilla does
   (from 26.4, `setup_compression` takes effect after `login_acknowledged`). It shows what the
   proxy really sends the server after translation, which the bot can't see. `--no-tap` leaves
   it out; it is off for flying-squid.
4. Writes the proxy's config file, pointing its backend at the tap, and starts the proxy with the
   command line below, its output in `proxy.log`. The proxy is ready when it accepts TCP
   connections on its listen port, within 30 s. A proxy that exits first fails the run.
5. Runs the bot through the proxy as `--client`, with its trace.
6. Stops the proxy, the tap and Calcite, whatever happened.

It prints the report (`client`, `backend`, `proxy` with its command, exit status and engine
problems, `tap`, `bot`, `error`) and exits 0 only if:

- every bot stage passed and no packet failed to parse in the bot;
- the proxy stayed up;
- every packet the tap saw parsed completely as a 26.4.1 packet, both ways;
- the proxy's log names no engine problem: no packet that a step failed on or that no step
  handled (its lines `<step>: <name> (<id>) in <protocol>: <message>`);
- after a `leave` that passed, Calcite's log says `<name> lost connection: Disconnected`.

Logs go to `tests/harness/.cache/e2e/<task>-<time>/`, or `--log-dir`: `backend.log`,
`proxy.log`, `proxy.toml`, `bot-trace.txt` (the bot's packets), `backend-trace.txt` (the tap's:
time, direction, state, 26.4.1 name, size, and the error of one that doesn't parse) and
`report.json`. The report's `tap` counts the packets by state and name each way.

`--backend squid --backend-version <v>` puts flying-squid (a small Minecraft server in Node,
PrismarineJS, MIT) behind the proxy instead of Calcite. That's for testing the harness itself;
see "Proving the harness".

### The proxy's command line

The proxy task implements this; `e2e` depends on it.

```
refract-proxy --listen 127.0.0.1:<port> --backend 127.0.0.1:<port> --config <file>
```

- `--listen <host:port>`: where clients connect.
- `--backend <host:port>`: the server behind it.
- `--config <file>`: the TOML file below. `--listen` and `--backend` win over the file.

The harness writes this config file. The proxy may accept more settings, but must accept a file
with only these:

```toml
[proxy]
listen = "127.0.0.1:42991"
online-mode = false          # clients log in offline; no Mojang session check

[backend]
address = "127.0.0.1:42990"
protocol = 779               # the backend's protocol, so the proxy needn't ask
forwarding = "velocity"      # "velocity" (modern forwarding) or "none"
secret = "3f9c…"             # only with forwarding = "velocity": Calcite's velocity-secret
```

What `e2e` expects of the process:

- It listens on `--listen` within 30 s of starting, and stays up for the whole run.
- It logs to standard output and standard error; both go to `proxy.log`.
- It exits on SIGTERM (Linux and macOS). On Windows the harness kills the process tree, since
  Windows has no SIGTERM.
- One client connection at a time is enough; the bot makes one.

`bin/passthrough-proxy.js` takes the same command line and copies bytes both ways untouched.
It's a stand-in for testing `e2e`; it ignores forwarding, so it can only reach a backend that
already speaks the client's version, without forwarding.

## refract-e2e: the repeatable run

```sh
REF=/path/to/refract-ref npm run e2e:refract -- --task e2e/774-779
node bin/refract-e2e.js --task e2e/774-779 --clients 26.1 --stay 30000
```

One command for the whole end-to-end check of Refract:

1. builds the proxy: `calx build --release proxy/refract_proxy.calx -o build/refract-proxy[.exe]`
   from the repository root (`--proxy <path>` uses a built one instead);
2. for each client in `--clients` (default `26.1,1.21.11,1.21.10,1.21.8,1.21.6,1.21.5,1.21.4,1.21.3,1.21.1,1.20.6,1.20.4,1.20.2,1.20.1,1.19.4,1.19.3,1.19.2,1.19,1.18.2,1.18.1,1.17.1,1.17,1.16.5,1.16.3,1.16.2,1.16.1,1.16,1.15.2`), one after another, runs `e2e`:
   Calcite 26.4.1, the tap, the proxy and the bot's whole session (login, spawn, chunks, move,
   chat, blocks, inventory, entities, container, weather, sign, tablist, damage, death, dimension,
   explore, stay, leave), with every check
   above, and stops everything;
3. prints a JSON summary (each client's stages, its error, the tap's packet counts and its log
   folder, under `tests/harness/.cache/refract-e2e/<time>/<protocol>/`) and exits 0 only if
   every client passed.

It takes about 40 s per client, most of it the 20 s stay: about 18 minutes for the 27 default clients. The clients are
the versions whose whole chain to 779 is written, newest first; add one to the default when its
steps merge. A client is named by the newest game version of its protocol (1.21.10 for 773), and
the bot runs as that version: minecraft-data gives 1.21.10 the same data as 1.21.9, the version
mineflayer lists as tested.

## login-probe: the ping and the login, per version

```sh
node bin/login-probe.js --task proxy/login --proxy ../../build/refract-proxy.exe --clients 1.20.1,1.19.3,1.21.4
node bin/login-probe.js --task proxy/login --proxy ../../build/refract-proxy.exe --clients 1.20.1 --online
```

How far a client gets through the proxy before the steps take over, for versions that can't
play through it yet as much as for those that can. It starts Calcite (Velocity forwarding) and
the proxy, and for each client version, one after another:

1. a server list ping at that protocol (minecraft-protocol's `ping`): the answer's
   `version.protocol` is the client's when the proxy can carry it, and the server's otherwise;
2. a minecraft-protocol client logs in offline and is followed through `compress`,
   `encryption_begin`, `success` and its state changes; it stops 1.5 s after it reaches play
   (before 1.20.2) or configuration, or after 15 s.

It prints a JSON report (each client's ping, `compress` threshold, whether encryption was asked
for and was on when `success` arrived, `success`'s fields, the states the client went through, a
kick) and exits 0 only if every ping answered with the client's protocol and every login ended
in `success`. Logs and `report.json` go to `tests/harness/.cache/login-probe/<task>-<time>/`.

**Online mode.** `--online` runs the proxy with `online-mode = true` and `session-server`
pointing at a local stand-in for Mojang's session server on base + 4 (`lib/session-server.js`),
which answers every `hasJoined` with 200 and the name's offline profile. minecraft-protocol's
client, logging in offline, answers the proxy's encryption request without asking Mojang (it
encrypts the shared secret and the verify token with the proxy's key) and switches encryption
on, so `success` only parses if both sides encrypt alike. The report also lists every
`hasJoined` request the session server got. This shows the proxy's encryption and its session
check with a real client; it doesn't show that Mojang's session server would say yes, since the
client never joins there. `--signed-key` gives 1.19 to 1.19.2 clients a chat signing key of their
own making (an RSA key pair; Mojang's signature on it is made up), so they answer with a salt and
a signature over the verify token instead of the encrypted token.

## Proving the harness

`npm run selftest` (or `node bin/selftest.js --task <name>`) runs, in order:

| Step | Proves |
|---|---|
| recorded-fixtures | All 16 minecraft-packets versions' recordings pass `validate` (3,358 packets) |
| synth-reproducible | The same seed gives the same synthesized stream, another seed another |
| calcite-backend | Calcite starts with forwarding, holds a direct 26.4.1 client (Calcite's protocol bot) at the `velocity:player_info` query, stops, its process is gone and its folder removed |
| bot-vs-squid | The bot passes every stage but the console's against flying-squid 1.18.2, with a 3 s stay (flying-squid's keep-alives aren't vanilla's) |
| e2e-passthrough | `e2e` passes: flying-squid 1.18.2 behind the passthrough proxy, bot 1.18.2, 3 s stay |
| e2e-reports-failure | `e2e` fails, and tears down, when the client can't join: a 26.1 bot through the passthrough proxy to Calcite 26.4.1 |

Steps that need `$REF` are skipped without it. On the build machine every step passes, in about
45 s.

flying-squid serves only some versions well enough for the whole scenario. 1.18.2 passes every
stage reliably. On 1.20.4, 1.21.1, 1.21.3 and 1.21.4 flying-squid sometimes sends a malformed
`sound_effect` (10 or 11 bytes left over), which the bot rightly reports. On 1.16.5 and older,
flying-squid never confirms window clicks, so `inventory` times out. These are flying-squid's
faults, not the bot's, and they show the bot catching a bad packet by name.

## Which versions the bot can drive

The bot is mineflayer 4.39.1 on minecraft-protocol 1.68.0. Both list the same tested versions,
and **the newest is 26.1 (protocol 775)**:

| Protocol | Game version | | Protocol | Game version |
|---|---|---|---|---|
| 47 | 1.8.8 | | 762 | 1.19.4 |
| 110 | 1.9.4 | | 763 | 1.20.1 |
| 210 | 1.10.2 | | 764 | 1.20.2 |
| 316 | 1.11.2 | | 765 | 1.20.4 |
| 340 | 1.12.2 | | 766 | 1.20.6 |
| 404 | 1.13.2 | | 767 | 1.21.1 |
| 498 | 1.14.4 | | 768 | 1.21.3 |
| 578 | 1.15.2 | | 769 | 1.21.4 |
| 754 | 1.16.5 | | 770 | 1.21.5 |
| 756 | 1.17.1 | | 771 | 1.21.6 |
| 758 | 1.18.2 | | 772 | 1.21.8 |
| 759 | 1.19 | | 773 | 1.21.9 |
| 760 | 1.19.2 | | 774 | 1.21.11 |
| 761 | 1.19.3 | | 775 | 26.1 |

That's 28 of Refract's 52 protocols. minecraft-protocol also lists 1.7, which is below Refract's
range. The bot accepts any protocol minecraft-data has (`--version 1.9`, `1.16.1`, ...), so the
other minor releases may well work, but mineflayer isn't tested on them upstream: a failure there
may be mineflayer's. **26.2, 26.3, 26.4 and 26.4.1 (776 to 779) can't be driven at all**: no
client library speaks them yet. Calcite's protocol bot speaks 26.4.1 and is what `capture` uses,
but it runs Calcite's own scenarios, not this one.

## What can't be tested automatically

- **Clients 26.2 to 26.4.1** end to end: no client library speaks them. Their packets can be
  schema-checked and synthesized from `data/supplement/pc`.
- **Clients of 1.14.2** (485): no client library speaks it. `login-probe` runs the 1.14.1 client
  announcing 485, which shows the proxy's ping and login at 485 but is not a 1.14.2 client. Its
  packets are 1.14.1's (data/supplement/README.md), which is schema-checked and was captured from a
  vanilla 1.14.2 server, but only 62 of 92 clientbound and 17 of 46 serverbound play packets were
  seen.
- **Online mode against Mojang.** Bots log in offline. `login-probe --online` runs the proxy's
  encryption and session check with a real client against a local session server, but no client
  with a Mojang account has logged in through the proxy, so Mojang's own answer is untested.
- **What a real client does with a packet.** `validate` checks layout; the bot checks what
  mineflayer understands. Neither renders the world, plays sounds, runs the client's own
  prediction or checks that a translated block looks right. Rendering, particles, sounds,
  animations, the tab list's looks and the like need a person with the real client.
- **Packets the scenario never causes**: combat with mobs, vehicles, villagers, books, signs being
  edited, scoreboards, other players, portals walked through and most of the rest. They're covered by
  `validate` on fixtures only.
- **Semantics of synthesized packets.** They're structurally valid and semantically random.
- **mineflayer's own limits.** Its physics and movement are close to vanilla's, not identical; a
  movement check that depends on exact client physics may pass or fail for mineflayer's reasons.

## Known faults in the libraries

- minecraft-protocol 1.68.0's writer for `registryEntryHolder` skips the 0 byte that marks an
  inline value instead of writing it, into a buffer from `Buffer.allocUnsafe`, so the byte is
  whatever was in memory. The harness serializes into zeroed buffers to stay deterministic. A
  mineflayer client sending such a field would send garbage; no serverbound packet the bot sends
  has one.
- flying-squid 1.12.0: see "Proving the harness".
- Calcite's protocol bot says in its comment that its record numbers states as vanilla's
  `ConnectionProtocol` orders them; the records it writes use handshake 0, status 1, login 2,
  configuration 3, play 4. `capture` reads them that way, checked against what each state holds.

## Licences

The harness's direct dependencies are MIT except **minecraft-protocol (BSD-3-Clause)** and
**vec3 (BSD)**. Among indirect ones are Apache-2.0, ISC, BSD-2-Clause, 0BSD, CC0, BlueOak and one
with no licence field (`range`, a flying-squid dependency). All are test-only: none is shipped with
Refract, and none is copied into it. minecraft-packets (MIT) is downloaded into the cache, not
committed. The committed capture is Calcite's output (MIT) on a flat world, and holds no Mojang
assets.
