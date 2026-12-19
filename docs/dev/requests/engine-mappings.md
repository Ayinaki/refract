# Requests from the registry mappings (engine/mappings, tools/datagen)

## For tools/supplement: registry files minecraft-data lacks

The mapping generator reads `data/supplement/pc/<version>/` in minecraft-data's layout before
minecraft-data itself. These are missing or wrong there, so the tables named are absent
(docs/dev/MAPPINGS.md, "Coverage"):

| What | Versions | Tables missing |
|---|---|---|
| Every registry file (`blocks.json`, `items.json`, `entities.json`, `particles.json`, `sounds.json`, `effects.json`, `enchantments.json`, `biomes.json`) | 26.2, 26.3, 26.4, 26.4.1 (776 to 779) | all of s775_776 to s778_779 |
| `sounds.json` | 1.9, 1.9.1, 1.9.2, 1.11, 1.12, 1.12.1, 1.13, 1.13.1, 1.14.1, 1.14.2, 1.14.3, 1.15.1, 1.16.1, 1.16.2, 1.16.3, 1.16.5, 1.19.3, 1.19.4, 1.20.5/1.20.6 | sound tables of the steps next to them |
| `enchantments.json` | 1.14 to 1.15.2 (477 to 578) | enchantment tables of s404_477 to s578_735 |
| Menu types (`windows.json` stops at 1.16.1) and block entity types (not in minecraft-data) | all, or at least 1.14 on | no `Menu` or `BlockEntityType` registry yet |

Mojang's data generator (`--reports`) writes `registries.json` with every registry and its
protocol IDs for 1.14 and later, which covers all of these from 1.14 on. Once the files exist,
add the two new registries to `REGISTRIES` and `FILES` in `tools/datagen/regdata.calx` and to
`Registry` in `engine/mappings/lookup.calx`, and run tools/datagen.

## For the owner of docs/dev/ARCHITECTURE.md

The layout lists `tools/mapgen/` as its own package `refract_mapgen`. The mapping generator was
built inside `tools/datagen` instead, as that already reads the same data and has the `--check`
mode (tools/datagen/README.md). Please change the `tools/mapgen/` line to say that `tools/datagen`
also writes `engine/mappings` and `docs/steps/mappings`, and that the reviewed rules live in
`tools/datagen/mappings/`.
