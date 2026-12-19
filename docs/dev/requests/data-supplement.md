# Requests from the version data (data/supplement, tools/supplement)

`data/supplement/pc/` now has 26.2, 26.3, 26.4 and 26.4.1 (776 to 779): `protocol.json`,
`version.json`, `packetNames.json` and every registry file, in minecraft-data's formats. What was
checked and what is unconfirmed: [data/supplement/README.md](../../../data/supplement/README.md).

## For engine/mappings

The registry files for 776 to 779 are there. The rest of `engine-mappings.md` was not part of
this task: `sounds.json` for the older versions listed there, `enchantments.json` for 1.14 to
1.15.2, and menu and block entity types. `tools/supplement` builds minecraft-data's registry
files from any version's `reports/registries.json`, which Mojang's data generator writes from
1.14 on, so adding those versions to `tools/supplement/versions.json` is the start.

## For the harness owner

26.4's online-mode login packets (`key` both ways, `apply_options`, `options_applied`) are the
main layouts no real bytes have checked: the vanilla capture runs offline. The online-mode client
`proxy.md` asks for would check them too. Capture them through it and run `validate` with
`--state login`.

## For the roadmap owner

`docs/dev/ROADMAP.md` lists "Version data for 26.2 to 26.4.1" as in progress. With this pull
request it is done.

Item 2 of the "Next, in this order" list, the `dispense_behavior` item component, is settled: the
component is sent as network NBT and the 26.4 and 26.4.1 data now say `anonymousNbt` (checked in the
jar and on the wire; see "Data components with no stream codec" in the data README). `s777_778`
no longer waits for it. Please remove that item and its link to
`docs/dev/requests/gen-tables-26x.md`, which this change deletes.
