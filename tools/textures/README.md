# Newer textures

Works out how older clients see newer blocks and items as themselves, and how the plugin makes the
resource packs for it out of Minecraft's own client. Why it works this way and what it can't do:
[Newer textures on older clients](../../docs/dev/LEGACY_TEXTURES.md).

Nothing of Mojang's is in the repository or the plugin, and nothing may be added: no picture, no model, no
jar and no finished pack, nor in a release, a CI cache or an artifact. The tool notes where in the client's
jar each file lies and what to change in it. The plugin fetches those bytes from Mojang when a server first
starts.

```sh
node tools/textures/build.js            # after any change here, and for a new Minecraft version
node tools/textures/build.js --check    # fails if something here changed since. Needs no client
npm test --prefix tools/textures
```

`build.js` reads which items each older game lacks from the engine's own mappings, and what they look like
from the newest client. It fetches that client and one for each version with a pack to `build/textures`,
which git ignores (some 700 MB the first time). Then it makes every pack there with the engine's own code,
because a game knows a pack by its SHA-1 and those must be in the engine, and reads each one back the way its game
does: a model or texture that isn't there, or a form that game doesn't know, stops it.

**For a new Minecraft version:** change `VERSION` in `jar.js` and the folder in `data.js`, give the version that
is now the second newest its line in `clients.js`, run `build.js`, and commit `made.json` with what it
wrote in `engine/gen`. A new kind of item model stops it with the item's name.

| File | What it has |
|---|---|
| `clients.js` | The versions that get a pack, and which protocols share one |
| `items.js` | How every missing item gets its look, for each way a game can tell items apart |
| `worn.js` | The models of items that 1.9 to 1.13.2 tell apart by how worn they are |
| `shapes.js` | Models of our own for the few items a game draws by code, such as chests and heads |
| `files.js` | Which files of the newest client a model needs, and the edits that make them readable for an older game |
| `looks.js` | The blocks with a look, and on which state |
| `verify.js` | Reads a finished pack as its game does |
| `jar.js` | Fetches a client and finds files in it |
| `recipe.js` | Writes `engine/gen/textures.bin`, the recipe the plugin makes the packs by |
| `pack.calx` | Makes the packs as the plugin does (`engine/textures`) |
| `data.js`, `mappings.js` | Read the block states, the items and the engine's mappings |
| `build.js` | Runs it all, and writes `engine/gen/looks.bin`: what the engine sends as what |
| `made.json` | What came out: each pack's items, size and SHA-1, and a hash of what it was made from |

To see a change in a game, build the plugin and run `node tests/harness/bin/textures.js --task <name>`. That
fetches from Mojang and checks what reaches a bot and what the server keeps. Only a real client shows what is
drawn: `tests/harness/scenes/newer-items.json` puts every item a version lacks in chests and opens them.
