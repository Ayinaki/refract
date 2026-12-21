# Newer textures

Says which newer blocks and items older clients see as themselves, on what, and how the plugin makes the
resource packs for it out of Minecraft's own client. Why it works this way and what it can't do:
[Newer textures on older clients](../../docs/dev/LEGACY_TEXTURES.md).

Nothing of Mojang's is in the repository or the plugin, and nothing may be added: no picture, no model, no
jar and no finished pack, nor in a release, a CI cache or an artifact. The tool notes where in the client's
jar each texture lies. The plugin fetches those bytes from Mojang when a server first starts.

```sh
node tools/textures/build.js            # after any change here, and for a new Minecraft version
node tools/textures/build.js --check    # fails if a file is out of date. Needs no client
npm test --prefix tools/textures
```

`build.js` fetches the client to `build/textures`, which git ignores, and makes the packs there with the
engine's own code. A game knows a pack by its SHA-1, so those must be in the engine.

**For a new Minecraft version:** change `VERSION` in `jar.js` and the folder in `data.js`, run `build.js`,
and commit `jar.json` with what it wrote in `engine/gen`. It stops if a texture has a new name or a block a
new state.

| File | What it has |
|---|---|
| `looks.js` | The list: which block or item gets a look, on which state, and the packs' files |
| `jar.js` | Fetches the client and finds the textures in it |
| `jar.json` | What it found: byte positions, checksums, and the packs' SHA-1s. Written by `build.js` |
| `recipe.js` | Writes the list and the positions as `engine/gen/textures.bin`, which the plugin works by |
| `pack.calx` | Makes the packs as the plugin does (`engine/textures`) |
| `data.js`, `mappings.js` | Read the block states, the items and the engine's mappings |
| `build.js` | Checks the list and writes everything |

To see a change in a game, build the plugin and run `node tests/harness/bin/textures.js --task <name>`. That
fetches from Mojang and checks what reaches a bot and what the server keeps. Only a real client shows what is
drawn.
