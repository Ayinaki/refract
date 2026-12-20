# tools/supplement

Scripts that build `data/supplement/pc/<version>/` for the versions minecraft-data lacks (today
26.2, 26.3, 26.4 and 26.4.1; 1.14.2 is a copy, see `derive.mjs` below), in minecraft-data's formats and names, from Mojang's official
server jars. What the data is, where each part came from and how far it is verified:
[data/supplement/README.md](../../data/supplement/README.md).

Everything mechanical is a script. The one manual part is the wire layouts of packets and types
that changed: they are read from the jar with javap and written down in `layouts/<version>.mjs`.
The steps for that are below.

## Requirements

| What | Why |
|---|---|
| Node 22 or later | every script |
| A JDK 25 (`java`, `javap` on the path) | the data generator, `java/*.java` (run as single-file programs), javap |
| `SUPPLEMENT_CACHE` | a folder **outside the repository** for jars, reports, facts and captures. The scripts refuse a folder inside it. In this project: `$REF/cache/supplement`. |
| `MINECRAFT_DATA` | a minecraft-data checkout (the folder holding `data/dataPaths.json`), for the baseline 26.1 |
| minecraft-protocol 1.68.0, protodef 1.19.0, prismarine-nbt 2.8.0 | the checks parse with minecraft-protocol's own compiled codecs. Found in `SUPPLEMENT_NODE_MODULES`, else `<SUPPLEMENT_CACHE>/node/node_modules`. `tests/harness/node_modules` (after `npm ci` there) has the same versions. |

Nothing unpacked from a jar is ever written into the repository: reports, facts, class text,
captures and server runs all stay under `SUPPLEMENT_CACHE`.

`versions.json` lists the versions, their protocol numbers and the version each is built from.
26.1 (775) is the baseline: its data is minecraft-data's.

## Rebuilding everything

From the repository root:

```sh
export SUPPLEMENT_CACHE=/path/to/refract-ref/cache/supplement
export MINECRAFT_DATA=/path/to/refract-ref/minecraft-data

node tools/supplement/fetch.mjs        # jars (SHA-1 checked), data generator reports, en_us.json
node tools/supplement/extract.mjs      # facts.json per version (java/Extract.java)
node tools/supplement/build.mjs        # registry files: blocks, items, entities, ... (all versions)
for v in 26.2 26.3 26.4 26.4.1; do node tools/supplement/layouts/$v.mjs; done   # layouts/<v>.json
node tools/supplement/protocol.mjs     # protocol.json and packetNames.json (all versions, in order)
```

Each script takes version arguments to do fewer. `protocol.mjs` builds a version from the
previous version's `protocol.json`, so run it in order. The layout scripts read the previous
version's built `protocol.json` (through `typeOf`), so after changing an early layout, rerun the
later layout scripts and `protocol.mjs` for every later version.

Then check (all in `tools/supplement/check/`):

```sh
node tools/supplement/check/reports.mjs                 # (a) packets and (b) registries against the reports
node tools/supplement/check/capture.mjs 26.4.1          # live capture from the vanilla server
node tools/supplement/check/parse.mjs 26.4.1            # (c) parse every captured frame
node tools/supplement/check/coverage.mjs 26.4.1         # what the capture exercised, and what changed unseen
node tools/supplement/streamless.mjs                    # component types with no stream codec read as network NBT
```

| Script | What it does |
|---|---|
| `fetch.mjs` | Downloads each server jar through Mojang's version manifest, checks its SHA-1, runs `java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports --server`, and takes `en_us.json` from the client jar for display names. |
| `extract.mjs`, `java/Extract.java` | Reads facts the reports lack from the running game's classes: per block hardness, resistance, light, occlusion, collision, tool requirement and loot table key; per entity size, category, classes and synched data; effects; attributes; the entity data serializer order. |
| `build.mjs` | Writes the registry files in minecraft-data's formats. Every field is derived from the reports and facts, except `blocks.material`, `blocks.drops` and `biomes.category`, which no rule reproduces from minecraft-data's own files: those are carried by name from the previous version and derived only for new entries. `materials.json` is carried whole, item IDs remapped by name. `--check <version> <out>` builds a version minecraft-data has and compares field by field. |
| `protocol.mjs` | Builds `protocol.json`: packet lists and IDs from `reports/packets.json` (names continued from the previous version by vanilla name), registry-keyed mappers (`MAPPERS`) rebuilt from `reports/registries.json`, then `layouts/<version>.json` applied. Fails if a new packet, or a new entry of a registry-keyed switch, has no layout. Writes `packetNames.json`. |
| `layouts/<version>.mjs` | The hand-written layouts (see below). `layouts/lib.mjs` has the builders. |
| `classdiff.mjs`, `java/ClassText.java` | javap text of every class in two jars, constant pool indexes removed; lists added, removed and changed classes. |
| `wireclasses.mjs`, `lib/wireview.mjs` | Narrows that list to the classes whose wire view changed: methods taking or giving a buffer or a stream codec, codec construction in static initializers, enum constant order. |
| `streamless.mjs` | Lists the data component types whose builder in the jar's `DataComponents` never calls `networkSynchronized`, and fails if `protocol.json` reads any of them as anything but `anonymousNbt`. Such a type is persistent only in the source, but `DataComponentType$Builder.build()` gives it `ByteBufCodecs.fromCodecWithRegistries(codec)`, so it is **sent**, as network NBT. |
| `javap.mjs` | javap of one class with every invokedynamic replaced by the method it binds, so `StreamCodec.composite(...)` reads field by field. |
| `enumids.mjs`, `java/EnumIds.java` | Encodes every constant of an enum with its own static stream codecs and prints the bytes; `--diff` compares two versions. |
| `check/reports.mjs` | (a) every packet mapper against `reports/packets.json` and `packetNames.json`; (b) blocks, state ranges and defaults against `reports/blocks.json`, every registry file and every registry mapper against `reports/registries.json`, enchantments and biomes against the server's `registry_data`. Reads outputs only. |
| `check/capture.mjs` | Starts the version's server jar offline on a free port (never 25565), logs in with a raw client, drives the server with console commands and a few probe packets, records every frame both ways, stops the server. 26.4 and later run with compression. |
| `check/parse.mjs` | Parses every captured frame with minecraft-protocol's compiled deserializer and the version's `protocol.json`. A frame passes only if every byte is consumed. |
| `check/coverage.mjs` | Which packets and which registry-keyed switch cases the capture exercised, and which packets and cases **changed since the previous version and were not seen**: the unconfirmed layouts. |
| `check/proto.mjs` | Loads `protocol.json` into minecraft-protocol's compiler, the way minecraft-protocol does for its own versions. |

## A version that is a neighbour's copy

`derive.mjs` is not part of the build above. For a version whose packets are known to be another
version's (today 1.14.2, protocol 485, which is 1.14.1's), `derived.json` names the version it is
built from and why; `MINECRAFT_DATA=<dir> node tools/supplement/derive.mjs` copies that version's
`protocol.json` from minecraft-data and writes a `version.json` with `derivedFrom`. Nothing else
is written. `tools/datagen` checks the copy against the original every run.

The evidence that a version is its neighbour's is the same kind as above, scaled down:

| What | How |
|---|---|
| The data generator's reports | `java -cp server.jar net.minecraft.data.Main --reports --server --output gen` (1.14.x jars are plain jars, not bundlers); compare `registries.json`, `blocks.json`, `commands.json`. |
| The classes | `java/ClassText.java` with `<root>` as the prefix reads the root-level classes of a 1.14.x jar (the game classes are unpackaged there); `classdiff.mjs` compares. Only works between versions whose obfuscated names are the same. |
| `check/capture114.mjs` | Runs a 1.14.x server jar offline, logs in announcing `--protocol`, writes with the tables of `--schema`, records every frame. Check the files with `tests/harness/bin/validate.js` against each neighbour's tables. |

## Writing the layouts for a new version

This is the manual part. `protocol.mjs` refuses to build until every new packet and every new
registry-keyed switch entry has a layout, but a packet whose layout **changed** keeps its old
layout silently. Finding those is the work.

1. Add the version to `versions.json`, then `fetch.mjs` and `extract.mjs` for it.
2. List the classes whose wire view changed against the previous version:

   ```sh
   node tools/supplement/wireclasses.mjs <previous> <new> --only=network --only=world
   node tools/supplement/wireclasses.mjs <previous> <new> --diff --only=<ClassName>
   ```

   Run it without `--only` once as well. A codec can live in any class: component records,
   particle options, entity data, argument types. Read every class in the list; for a class
   whose only change is a rename or a move, note it and go on. Do not filter classes out of the
   list by pattern: in 26.4, `PositionPath$Stepped` gained a field in a class an exclusion
   pattern had hidden, and only the capture found it.
3. Check the enums. A reordered or extended enum changes wire IDs without changing any codec:

   ```sh
   node tools/supplement/enumids.mjs <new> <EnumClass>... --diff <previous>
   ```

4. For each changed class, read the codec with `javap.mjs <new> <Class>` (and the previous
   version's for comparison): field order, each field's codec (`ByteBufCodecs.VAR_INT`,
   `.optional`, `.list`, `holderRegistry`, `holder`, a record's own `STREAM_CODEC`), and any
   hand-written `write`/`read`. Where a Calcite branch exists for the version
   (`$REF/cache/supplement/calcite`, branches `26.3` and `26.4`; `$REF/calcite` is 26.4.1),
   compare with its `src/protocol` codec as a second reading. Calcite is a second reading, not a
   source: when the two disagree, the jar wins and the disagreement is written down.
   A data component whose builder gives no stream codec is not "never sent": the builder falls
   back to the codec's network NBT (`anonymousNbt`). `streamless.mjs` lists them and checks the
   layouts; run it for every new version.
5. Write `layouts/<new>.mjs` in minecraft-data's protodef form. It can:
   - replace a whole packet or type (`play.toClient.types.packet_x`, `types.X`), starting from the
     previous version's with `typeOf(previous, path)` and `withFields` / `addField` when only a
     field changes;
   - give the layout of a registry-keyed switch entry under `cases['<mapper what>']` (`null`
     reads nothing);
   - name new packets under `packetNames` (vanilla name to minecraft-data name). A new packet
     otherwise gets its vanilla name; a packet whose vanilla name is unchanged keeps its name.

   Comment each entry with the class it was read from. Then `node layouts/<new>.mjs` and
   `node protocol.mjs <new>`.
6. Add a registry to `MAPPERS` in `protocol.mjs` when a new registry starts keying a switch or a
   mapper (`since` says from which version), and to `check/coverage.mjs`'s walker if its entries
   appear in parsed packets under a new field name.
7. Confirm with real bytes: `check/capture.mjs`, `check/parse.mjs`, then `check/coverage.mjs`.
   Add console commands (or probe packets, for serverbound layouts) to `capture.mjs` until
   the packets and cases you changed are seen, where the server can be made to send them. What
   stays in coverage's "changed and not seen" list is unconfirmed: list it in
   `data/supplement/README.md`.
8. `check/reports.mjs`, and `tests/harness`'s `validate` on any real capture of that version.

## Known limits of the tools

- `blocks.drops` follows minecraft-data's apparent rule: what the block drops broken by hand with
  no enchantment, chance conditions failing. Where minecraft-data's 26.1 data disagrees with that
  rule (see data/supplement/README.md), carried entries keep minecraft-data's value.
- `materials.json` is carried, not derived: a tool item added in a later version would be
  missing from it. None was added in 26.2 to 26.4.1.
- minecraft-protocol's `varlong` writer works on 32-bit numbers, so a capture probe cannot tell a
  `varlong` from a `varint` for values that fit both (the structure block seed).
- The capture runs in offline mode. Packets of online-mode login (26.4's `key`, `apply_options`,
  serverbound `encryption_begin` and `options_applied`) cannot be captured this way.
