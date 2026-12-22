# What the numbers mean, by version

minecraft-data says how a packet is laid out, not what the numbers in it mean. These scripts read that from
the game itself, for all 52 protocols: enums, tables of constants, registries, which properties each block has, the
synched data of every entity with its index and type, and the hit boxes of 1.8 to 1.13.2.

| File | What it is |
|---|---|
| `extract.mjs` | Runs the Java programs over every jar and writes raw facts outside the repository. |
| `java/Facts.java` | Starts the server's own classes and asks them for their registries, enums and entity data. |
| `java/OldRegistries.java` | The registries of 1.8 to 1.13.2, which have no report to read. |
| `java/OldSizes.java` | The hit boxes of 1.8 to 1.13.2, from the constants in each entity's constructor. |
| `compile.mjs`, `enums.mjs`, `entities.mjs` | Make `data/semantics/*.json` from the raw facts, one line per change. |

```sh
node tools/semantics/extract.mjs --ref <folder with the jars> --out <folder outside the repository>
node tools/semantics/compile.mjs --raw <that folder> --ref <folder with the jars>          # writes data/semantics
node tools/semantics/compile.mjs --raw <that folder> --ref <folder with the jars> --check  # only compares
```

**The jars, Mojang's mappings and the raw facts stay out of the repository.** The tables hold names and numbers.

From 1.14.4 on, class and field names come from Mojang's mappings, or from the jar itself since 26.1. Older jars have none.
Their classes are matched with the next version's by the entities that have them, and their fields by order and type;
the few that don't match that way are in `OLD_FIELDS` in `entities.mjs`, and boxes no constructor sets in `OLD_BOXES`.
`compile.mjs` prints what it can't match and then ends with an error.

`tests/harness/lib/semantics.js` reads the tables. [Every entity](../../docs/dev/TESTING.md#every-entity) and
[the meaning of every field](../../docs/dev/TESTING.md#the-meaning-of-every-field) use them.
