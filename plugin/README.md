# Refract for Calcite

Refract 0.1.0 targets **Calcite 26.4.1, protocol 779**. The native SDK and test server
come from [Calcite main at 65934228](https://github.com/ellipog/calcite/commit/65934228c9394d88e962f681c6020c9caa084b75).
Use a server with API 1.7, connection heaps, default packet grants and legacy login.
The [release bundle](https://github.com/TrygveDev/refract/releases/download/v0.1.0/refract.calcite)
contains Linux x64 and Windows x64 libraries. Calcite selects the matching library.

## Install the bundle for your OS and CPU

Stop Calcite, drop **refract.calcite** directly into `plugins/` and restart. If you
used the earlier `plugins/+raw_packets/` test folder, move the bundle out of it.
Keep only one copy. With default settings Calcite grants the requested `raw_packets`
access, including login frames. An explicit denial prevents Refract from loading.

If you use `require-trusted-plugins=true`, review the native binary before adding
`refract` to `trusted-plugins` in `calcite.properties`. A capability grant alone
cannot authorize an untrusted native library in strict mode.

## Settings

On its first start Refract writes `plugins/refract/config.toml` with every setting at its default.
Edit it and **restart the server**: Calcite reads the file when it loads the plugin. A key you
leave out keeps its default. A misspelled key or a value of the wrong type is named in a warning at
startup and also keeps its default.

| Key | Default | What it does |
|---|---|---|
| `debug` | `false` | Debug mode, below. |
| `trace` | `false` | Also logs the packets of each connection. Needs `debug = true`. |
| `trace_players` | `[]` | Trace only these players, such as `["Steve"]`. Empty traces everyone. |
| `trace_skip` | movement, chunks, keep-alives and other constant traffic | Packets the trace leaves out, by name. |
| `trace_lines_per_tick` | `40` | The most trace lines one connection logs in one server tick, 1 to 1000. |
| `true_heights` | `false` | Which 256 blocks of the overworld players on 1.16.5 and older see: the lowest 256, shown 64 too high, or y 0 to 255 at the real heights. Not for flat worlds. See [True heights](#true-heights). |

At each start Calcite adds the keys an existing file lacks, such as a setting from a newer version, and
keeps your values.

### Adding a setting

1. Add one `Setting` to `catalog()` in [`engine/settings.calx`](../engine/settings.calx): its key,
   its default (`Value.Flag`, `Value.Number` with `min` and `max`, or `Value.Names`) and the comment
   operators see above it. The file, its parsing and its warnings follow from that entry.
2. Read it. In a step's handler, use `ctx.flag("key")`, `ctx.number("key")` or `ctx.names("key")`; in
   the plugin, use the same methods on `Settings`. The values are fixed for the whole connection. A read
   searches the catalog by name, so a handler that runs often should read once, at the login packet
   for example, and keep the answer in the step's storage. A key the catalog lacks, or one of
   another type, panics: cover the read with a test.
3. Add a row to the table above.

In a test, `translator.configure(Settings.read(String("key = true")))` sets it for one connection.
Without that call a translator has the defaults.

## True heights

Minecraft 1.16.5 and older has 256 blocks of height, from y 0 to 255. The overworld on a 26.4.1 server
has 384, from y -64 to 319, so these players only see a part of it. `true_heights` picks the part.

| Players on 1.16.5 and older | `false`, the default | `true` |
|---|---|---|
| See the overworld | from y -64 to 191 | from y 0 to 255 |
| Read heights (F3, minimaps and other client mods) | 64 too high: the sea is at 127 | as on the server: the sea is at 63 |
| See the clouds | at server y 64, right above the sea | at y 128, as on an old server |
| Dig and explore below y 0 | yes, down to the bedrock | no |
| See builds and mountains above y 191 | no | yes, up to y 255 |
| Work with `/tp`, command blocks and coordinates in chat or on signs | only after taking 64 off the height they read | yes, the heights agree |

The Nether and the End start at y 0 and are the same with both values. Players on 1.17 and newer see
the whole world and never notice this setting.

With `true`, players on 1.16.5 and older give up:

- **Everything below y 0.** They can't see it, dig there or walk into it. Most diamonds and
  the deep dark are out of reach for them.
- **The layer at y 0 itself.** They see it as bedrock, whatever is there, chests included. Without that
  floor they would fall into a world they can't see and hang there. What they do to the bedrock
  changes nothing on the server.
- **Freedom to walk over a cave that is open at y 0**, unless `allow-flight=true` is set in
  `server.properties`. They stand on bedrock where the server has air, so with `allow-flight=false`
  the server kicks them for flying after about four seconds. With `allow-flight=true` they can walk
  there. That setting is for the whole server and turns off its check for flying for everyone.

A player on these versions who is below y 0 anyway is stuck there until an operator teleports
them up, such as with `/tp <player> ~ 80 ~`. That can happen to someone who was below y 0 when you changed the
setting, or who is teleported there.

**Keep `false` for a flat world** and any other world whose ground is below y 0. The default flat
world lies at y -64 to -61, so those players would be stuck under the bedrock.

With `false`, Refract moves every position the game sends as a position. It doesn't change numbers
in text: a coordinate in chat, on a sign or in a command keeps the server's height. From 1.13, Tab
in a command such as `/tp` fills in the height the player reads, which is 64 too high.

## Debug mode

Use it when something looks wrong in a game, such as a block that won't break or an item that comes
back, and the log says nothing.

1. Set `debug = true` in `plugins/refract/config.toml`. To see the packets too, set `trace = true` and
   your name in `trace_players`.
2. Restart the server. It logs `[refract] Debug mode is on`.
3. Join, make the glitch happen, and leave. Leaving writes the summary.
4. Copy the lines with `[refract]` from the server log, `logs/latest.log`.

With `debug` on, the log gets a warning for each packet Refract failed to translate, as it happens, and
a summary of the connection when the player leaves. It has player names, and with `trace` also block
positions, items and entities, but no chat text, addresses or account details. An error message
can quote a value from the packet it is about.
[Reading the output](../docs/dev/DEBUG.md) explains each line and how to turn it into a bug report.

Turn it off again when you are done: the trace writes a lot. With `debug` off Refract logs the first
translation error of a connection and, if it lost any packets, one line of counts when the player
leaves. A connection without losses logs nothing.

## Older builds with connection heaps

For a host predating #1368, merge the following
section into `plugins/capabilities.toml`, preserving other plugins and avoiding a duplicate
`[plugins.refract]` table.

```toml
# Refract needs access to raw frames on connections it translates.
[plugins.refract]
grant = ["raw_packets"]
```

The sample grants only raw packet access and leaves the server's time limits intact.
The [join tests](../docs/dev/ROADMAP.md#one-file-install) cover both the original
10 ms frame limit and the 20 ms translator allowance merged in Calcite #1341.
Start Calcite and check for
`Loaded plugin refract` and `Refract native translator for protocol 779`.
Use the normal server address. No forwarding or extra listener is needed.

Keep the server's existing authentication policy. For online login from 1.8 through 26.3,
the host needs the legacy exchange merged in
[Calcite #1350](https://github.com/ellipog/calcite/pull/1350).
On hosts without that exchange, Refract refuses those online joins before
session lookup. Offline joins continue to work. See [compatibility](../docs/dev/CALCITE_LIMITS.md).

## Build

Use Calx `0.1.0-nightly.202612201104`, Bash, Git and a Calcite executable with the host changes
above. From the Refract repository root:

```sh
CALCITE=/absolute/path/to/calcite bash plugin/build.sh
```

The script fetches the pinned SDK, builds a safe-only plugin with interrupt polling,
and packs `build/plugin/refract.calcite` for the local OS and CPU. No compiler is needed to install it.

To package both x64 platforms, build the Linux plugin with the pinned compiler and
SDK from the same source revision. Rename the compiled library to `linux-x64.so`
and pass its path to `bash plugin/build.sh /path/to/linux-x64.so` on Windows.
The script includes both libraries, the directory listing, license and notices.
Test the resulting archive on each platform before publishing.

## Verify

```sh
npm ci --prefix tests/harness
export REFRACT_CALCITE=/absolute/path/to/calcite
node plugin/check.mjs
node plugin/debug-check.mjs --task debug-mode    # debug mode off, on and with the trace
node tests/harness/bin/refract-e2e.js --task direct --clients 1.15,1.19,1.21.4,26.1
node upstream/check-online.mjs --calcite "$REFRACT_CALCITE" --calcite-src /path/to/calcite-source
```

The last command uses a local session service. The [testing guide](../docs/dev/TESTING.md)
covers the full matrix and optional `--bot` scenarios. The test servers bind to loopback.
