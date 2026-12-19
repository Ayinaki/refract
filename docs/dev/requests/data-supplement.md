# Requests from the version data (data/supplement, tools/supplement)

`data/supplement/pc/` now has 26.2, 26.3, 26.4 and 26.4.1 (776 to 779): `protocol.json`,
`version.json`, `packetNames.json` and every registry file, in minecraft-data's formats. What was
checked and what is unconfirmed: [data/supplement/README.md](../../../data/supplement/README.md).

## For tools/datagen and the roadmap owner: run tools/datagen

This is item 1 of the work queue in `docs/dev/ROADMAP.md`, and what
`docs/dev/requests/tools-datagen.md` and `engine-mappings.md` wait for. The generated files are
not this task's to commit, so they were not. In a scratch copy of the tree,

```sh
calx run tools/datagen/refract_datagen.calx -- --minecraft-data ../refract-ref/minecraft-data
```

read the four folders (`776 26.2: supplement 26.2` and so on), reported nothing for 776 to 779
beyond the usual note on the legacy ping, and changed 18 files: `engine/gen/packets.calx`,
`engine/gen/carriers.calx`, `engine/mappings/mappings.bin`, `engine/mappings/data.calx`, and the
diff and mapping pages of s775_776 to s778_779 with their READMEs. The 778 to 779 diff shows one
changed packet, serverbound `set_game_rule`, as expected.

The packet names the engine follows the state by (`docs/dev/requests/engine-core.md`) are all
present in the four versions: `set_protocol`, `success`, `login_acknowledged`,
`finish_configuration` both ways, `start_configuration` and `configuration_acknowledged`.

Still missing for tools/datagen: 485 (1.14.2), which was not part of this task.

## For engine/mappings

The registry files for 776 to 779 are there. The rest of `engine-mappings.md` was not part of
this task: `sounds.json` for the older versions listed there, `enchantments.json` for 1.14 to
1.15.2, and menu and block entity types. `tools/supplement` builds minecraft-data's registry
files from any version's `reports/registries.json`, which Mojang's data generator writes from
1.14 on, so adding those versions to `tools/supplement/versions.json` is the start.

## For the proxy

The 19 packet IDs `proxy/ids.calx` carries for 778 and 779 (`fallback`) all match Mojang's
reports for 26.4 and 26.4.1. Once tools/datagen has run, the engine has packet names for 776 to
779 and the fallback can go, as `proxy.md` says.

## For the harness owner

26.4's online-mode login packets (`key` both ways, `apply_options`, `options_applied`) are the
main layouts no real bytes have checked: the vanilla capture runs offline. The online-mode client
`proxy.md` asks for would check them too. Capture them through it and run `validate` with
`--state login`.

## For the roadmap owner

`docs/dev/ROADMAP.md` lists "Version data for 26.2 to 26.4.1" as in progress. With this pull
request it is done.
