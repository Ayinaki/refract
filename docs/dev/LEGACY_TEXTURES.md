# Newer textures on older clients

An older game has no picture of a newer block, so Refract sends it the closest old one: leaf litter
reaches 1.8.9 as a dead bush. This is about showing the newer look instead, with a resource pack
Refract offers when a player joins: what is possible on which versions, what it costs, and how
`newer_textures` works.

Checked on 2026-12-21 against Mojang's clients (decompiled, 1.8 to 26.4.1), Calcite at `2d096022`, and
Mojang's terms as they stood that day. "Real client" means Mojang's own client in the `real-client`
workflow, with somebody looking at its screenshots.

**The owner's choice, 2026-12-21:** Minecraft's own textures, option B of section 5, done by the plugin
itself. It fetches them from Mojang the first time a server starts. Nothing of Mojang's goes in the
repository, the plugin file, a release, a CI cache or an artifact, screenshots with their textures included.

## The short answer

- **It works from 1.13 on, for about a third of the missing blocks and nearly every missing item.** Full
  cubes, leaves, plants and flat things can get a look of their own. Stairs, slabs, walls, fences and
  everything a game draws in code can't.
- **On 1.8 to 1.12 there is little to gain.** There are looks to spare for about 60 of 900 missing blocks, and
  items can hardly be told apart.
- **1.8 has a setting of its own, off.** 1.8.7 to 1.8.9 crash when a player says yes to a server's pack and
  their game folder has no `server-resource-packs`. That is a fault in Mojang's code.
- Calcite's own resource pack for plugins can't be used: it is one pack for every version. Refract
  offers its own, but until Calcite can serve a plugin's packs somebody has to host the files.

## 1. Getting a pack to the player

**Through Calcite: no.** Calcite puts the `assets/` of all plugins together in one zip and offers it to
every client right after `login` (`src/server/plugin_resource_pack.calx`,
`push_plugin_resource_pack` in `src/server/network.calx`). A plugin can't choose by version. The pack's
`pack.mcmeta` names format 104 only and has no `pack_format`, which older games need. It would also
change the game for players on 26.4.1, who need nothing.

**By Refract: yes.** Refract writes the packets, so it can offer each version its own address and hash,
and take the answer out before the server sees it. No capability but `raw_packets` is needed.
It can't serve the file: plugins have no listening socket. So the packs have to lie on a web server of the
operator's for now (`newer_textures_url`). A change in Calcite that lets a plugin publish packs, served on
the game's own port, is being written. With it the operator sets nothing.

## 2. Other packs, refusals and failures

A game before 1.20.3 holds **one** server pack. A second one replaces the first. From 1.20.3 each has a
UUID and they stack. So for older clients Refract offers nothing when the server or a plugin has a
pack, and gives up its own look if one comes later. Calcite sends the server's pack before `login`
and its plugins' right after it, so Refract knows when it has to choose.

| Client | The question | A no | A failed download |
|---|---|---|---|
| 1.8 to 1.16.5 | The game's own words, yes or no. The answer is remembered per server | The player stays | The player stays |
| 1.17 to 1.20.2 | Refract's words can be added. A pack can be *required* | Stays, unless required: then the game leaves by itself | Stays |
| 1.20.3 and newer | As above, one question per pack | As above | As above |

- **Refract's offer never gets anyone kicked.** It is never required, and the server doesn't hear the answer.
- **It can cost the server's own pack later.** Up to 1.16.5 a remembered no is given to every later pack of
  that server without asking. With `require-resource-pack=true` Calcite then removes the player. This
  can only happen if the operator adds a pack after players have said no to Refract's.
- **1.8.7, 1.8.8 and 1.8.9 crash on their first pack.** Before it downloads, the game tidies
  `server-resource-packs`. If the folder isn't there it stops with `Parameter 'directory' is not a directory`.
  Seen in a real 1.8.9, with a crash report. By its code it does so on every try until the folder exists.
  1.8 to 1.8.6 don't tidy, and from 1.9 the game catches the error. The folder comes with the first pack
  downloaded into that game folder, also by another version up to 1.20.2. All of 1.8 speaks one protocol, so
  the server can't tell these three from the rest, nor whether a player has the folder. Any server with a
  pack has the same problem.

## 3. What can be told apart

A resource pack gives a look to a *block state*. A stand-in can only look different from the real thing if it
is sent as a state the real thing never uses. So the engine needs *carriers*: two states of the client
that look and act the same. Real blocks go out as the one, the stand-in as the other, and the pack restyles
that other. An oak sapling, for example, has a hidden growth stage that nobody can see.

The next table counts carriers against missing blocks, those with the fewest looks first. It is an upper
limit by counting, not a finished list: some carriers will turn out wrong for a block.

| Client | Missing blocks | Can get a look | Full cubes | Leaves | Plants and flat | Doors | Trapdoors | Gates |
|---|---|---|---|---|---|---|---|---|
| 1.8.9 | 909 | 56 | 13 of 228 | 0 of 8 | 43 of 87 | 0 of 15 | 0 of 20 | 0 of 7 |
| 1.12.2 | 860 | 60 | 17 of 204 | 0 of 8 | 43 of 86 | 0 of 15 | 0 of 20 | 0 of 7 |
| 1.13.2 | 710 | 196 | 126 of 179 | 8 of 8 | 42 of 50 | 7 of 15 | 7 of 15 | 6 of 7 |
| 1.14.4 | 635 | 191 | 124 of 172 | 8 of 8 | 39 of 46 | 7 of 15 | 7 of 15 | 6 of 7 |
| 1.16.5 | 548 | 182 | 124 of 137 | 8 of 8 | 27 of 33 | 9 of 13 | 9 of 13 | 5 of 5 |
| 1.19.2 | 378 | 125 | 76 of 76 | 5 of 5 | 20 of 22 | 10 of 12 | 10 of 12 | 4 of 4 |
| 1.20.1 | 308 | 107 | 65 of 65 | 4 of 4 | 16 of 17 | 10 of 10 | 10 of 10 | 2 of 2 |
| 1.21.1 | 251 | 60 | 34 of 34 | 4 of 4 | 16 of 17 | 2 of 2 | 2 of 2 | 2 of 2 |
| 1.21.11 | 145 | 31 | 22 of 22 | 3 of 3 | 3 of 3 | 1 of 1 | 1 of 1 | 1 of 1 |

What is left is stairs, slabs, walls, fences, panes, buttons, pressure plates, carpets, and what the
game draws in code: chests, signs, beds, heads, shulker boxes. Nearly all of their states are in use.

- **From 1.13 most cubes ride on note blocks and leaves.** A note block has 50 notes and signals that all look
  alike, times its instruments. One goes to the real note block and 49 are free. The instruments can't be
  used: the game changes them itself when the block below changes. The real one loses the colour
  of its note particle.
- **Tripwire suits plants and flat things.** It is drawn with transparency, and "powered" and "disarmed" show
  nowhere, which leaves 96 looks to spare. Not used yet.
- **Render layers are fixed per block.** Pressure plates and note blocks are drawn without transparency,
  so leaf litter is cut out as geometry. Glass and grates have to ride on leaves.

Items are easier:

| Client | How a stand-in item is told apart | How many |
|---|---|---|
| 1.8.9 | By item and damage value only | The six infested blocks. Only good for items that are blocks |
| 1.9 to 1.13.2 | Also by how worn it is, but only items that wear out | Up to the 117 missing items on 1.12.2 that don't stack |
| 1.14 and newer | `custom_model_data`, a number on the item | Every missing item |
| 1.21.2 and newer | Also `item_model`, a name | Every missing item |

## 4. Shape and behaviour

The game takes everything but the picture from the carrier: what you bump into, the outline, how long it
takes to dig, the sound, and what a click does before the server has answered. This rules out:

- **another shape:** a stair on a note block would look like a stair and stop you like a cube;
- **a carrier that opens or does something** in the game's own prediction, such as a trapdoor for a flat thing;
- **see-through blocks on solid carriers**, above.

A plant can stand anywhere, though: the game leaves it to the server to break one on the wrong ground.
And the carrier can do better than today's stand-in. A 1.8.9 player can't place leaf litter on grass today,
because the game takes it for a dead bush and refuses by itself. With the pack it works.

It also shows in small ways. Moss on a note block digs at a note block's speed (hardness 0.8, not 0.1)
and sounds like wood. Leaf litter on a pressure plate has a thin outline where the real one has a slightly
taller one, and it can be walked through, as it should.

## 5. Whose textures

This is a reading of the terms by a program, not legal advice. The repository and the published plugin have no
Mojang assets today, and neither option below puts any there.

What Mojang writes, in the [EULA](https://www.minecraft.net/en-us/eula):

> you must not distribute anything we've made unless we specifically agree to it. By "distribute
> anything we've made" what we mean is: give copies of our game software or content to anyone else

> By "Mods," we mean something original that you or someone else created that doesn't contain a substantial
> part of our copyrightable code or content.

and in the [usage guidelines](https://www.minecraft.net/en-us/usage-guidelines):

> Our assets, we mean the code, software, graphics, textures, images, models, sounds and other audio
> from any of our games

> Do not redistribute our games or any alterations of our games or game files

| | A. We draw them | B. The operator's server builds the pack from Mojang's client |
|---|---|---|
| Look | Close, never the same. As good as the time spent | Exactly the newer game's |
| Work for us | Two parts: the engine's list of carriers, the same for both, and the drawings. 1.16.5 needs some 180 blocks and 700 items, many of them variants of one another | The list of carriers and a tool that fetches the client from Mojang, takes the pictures out and turns newer model files into older ones |
| Work for the operator | The setting | Runs the tool, agrees to the terms, hosts the result |
| What is clear | We may distribute something original | Fetching the client from Mojang is what the terms ask for: downloads must "come from a source that we authorize" |
| What isn't | The EULA also claims the "look and feel" of a single block. A lookalike drawn from scratch is common in resource packs, but not named as allowed | **The server then gives copies of Mojang's textures to its players.** The text above forbids that without a "specifically agree", and has no exception for players who own the game. Not clearly allowed, and the operator carries it |

A third way, a pack the *player* builds from their own game, avoids the question. It needs the player to
install something, which is what Refract is there to avoid.

## 6. Size and time

| | |
|---|---|
| The packs so far | 16.0 KB (1.8.9) and 21.4 KB (1.16.5) |
| A full pack | Estimate: under 1 MB a version. Mojang's 26.4.1 block and item textures average 264 and 204 bytes |
| Fetched on the first start | 35.9 KB in four parts, out of a client of 42.6 MB |
| From the server's start to finished packs | About 1 s here. Not on the tick: starting and joining don't wait |
| Limit in the game | 50 MB on 1.8.9, 100 MB on 1.16.5 |
| Joining, no pack offered | No change |
| Joining, answered at once | 25 to 90 ms from the offer to the first chunk, with a bot on the same machine |
| Loading in a real 1.16.5 | 3 s from yes to loaded, on a CI runner without a graphics card, most of it the game reloading its own resources. That grows with the player's own packs |
| Later joins | The file is kept under its hash or address and not downloaded again. The game still reloads |

Refract holds back what the server sends between the offer and the answer, 30 seconds at most. A chunk
that left before the answer would keep the old look until it is loaded again.

## How it works

So far there are packs for 1.8 to 1.8.9 (47) and for 1.16.4 and 1.16.5 (754). They cover leaf litter with every
facing and amount, a full block (moss), a plant (torchflower) and, on 1.16.5, an item (amethyst shard).

| Stand-in | Carrier | The real block then goes as |
|---|---|---|
| Leaf litter, 16 states | The two weighted pressure plates with a signal of 2 to 15 | Signal 1, which looks the same |
| Torchflower | Oak sapling about to grow | Oak sapling |
| Moss block, 1.16.5 | Note block, note 1 | Note block, note 0 |
| Moss block, 1.8.9 | Infested mossy stone bricks | Mossy stone bricks |
| Items, 1.16.5 | The stand-in of today with `custom_model_data` 14000000 + the item's 26.4 ID | Untouched |
| Leaf litter and moss as items, 1.8.9 | Infested cobblestone and infested mossy stone bricks | The plain block, under its own name |

**The list.** `tools/textures/looks.js` says what gets a look, on what, and which files a pack has. `build.js`
checks it, refuses two looks on one carrier or a real block that still lands on one, and writes two files for the
engine: `engine/gen/looks.calx`, what to send as what, and `engine/gen/textures.bin`, the recipe for the packs.

**Fetching.** Mojang's client is a zip of 42.6 MB, and a plugin gets 16 MB an answer. The recipe names the
stretches of it that hold the textures, and `plugin/textures.calx` asks for those with a `Range`. It is a chain
of asynchronous steps, one a call, because a call has 10 ms and keeps nothing in memory for the next:

1. Look in `plugins/refract/files/textures`. If every pack is there and has the right SHA-1, that was all.
2. Fetch each part, compare its SHA-256, take the textures out and compare each one's CRC.
3. Make each pack (`engine/textures`) and compare its SHA-1 with the one the engine offers. The recipe is
   fixed, so every server makes the same bytes, and the hash can be in the engine.
4. Delete the packs an older Refract made.

Whatever goes wrong ends the chain with one line in the log, and the next start begins again. That
includes a server that ignores the `Range` and answers 200 with the whole file: it is not read.

**Making a pack.** Most textures are copied as they lie in Mojang's file, still packed. Two need work
(`engine/textures/picture.calx`): leaf litter is grey in the file and coloured by the biome, so it gets the colour of a
forest's dry leaves, and because plates are drawn without transparency its model is cut out along the picture's edges.

**Offering it.** `engine/steps/s777_778/packs.calx` makes the offer and reads the answer, and `looks.calx` changes what is
sent. All of it is in the top step, in 26.4's IDs. The steps below pass the carriers on like any other
block. `ctx.hold` and `ctx.release` (`engine/hold.calx`) keep packets back until the answer is there. The
marks and names of stand-in items are those of `engine/types/patch.calx`. The number comes off
again when the client sends the item back.

**In strict mode** (`require-trusted-plugins=true`) a trusted plugin gets every capability it declares, so there is
nothing more to allow. A plugin that is denied `net_http` or `files` still loads and translates.

What was looked at:

| | 1.8.9 | 1.16.5 |
|---|---|---|
| Fetching from Mojang, a second start, a damaged pack, eight ways to fail and strict mode (`tests/harness/bin/textures.js`) | Run against Calcite `2d096022` on Windows | The same |
| Bots: yes, a slow yes, no, failed, silent, and a server with its own pack (the same command) | Verified end to end | Verified end to end |
| Mojang's own client, yes to the pack (run 50917225513, every screenshot read) | Drawn right: all four amounts of leaf litter, a patch with every facing, moss, torchflower, the items in a chest and in the hand. Real dead bushes, plates, saplings, infested bricks and note blocks look as they should. Leaf litter and moss placed by the player stay, and leaf litter dug by the player is gone on the server | The same, and the torchflower and amethyst shard as items |
| Mojang's own client with 1.8's setting left alone (run 50917919337) | Asked nothing, joined and stayed for 60 seconds | |
| Yes without a `server-resource-packs` folder (the same run) | **The game crashed** | Logs an error and goes on |
| No, in a real client (run 50903433349, with an earlier pack) | Plays on with today's stand-ins | The same |
| Real terrain, view of 10 chunks, answer after 3 s | 473 chunks, all within 0.8 s of the answer, no time-budget fault | The same |
| All other versions | Unit-tested that no pack is offered to them | |

Not tested: a failed download in a real client, a player's own packs on top, clients with mods such as OptiFine,
and a server in online mode.

Known gaps:

- On 1.8.9 the item is a full block to the game: it won't place it in the space the player stands in, and
  a full block flashes up for one round trip. Torchflower and amethyst shard items keep their old look.
- A player who takes longer than 30 seconds to answer yes sees the new look only on chunks sent after that.
- Three stand-ins and one item prove the way, not the amount: a real version needs the full lists.

## What comes next

1. Packs served by Calcite itself, so that the operator sets nothing.
2. On 1.8, a message in the chat that explains the folder and offers the pack to players who have made it.
3. Lists of carriers for 1.13 to 1.21.11, starting with the blocks and items players meet most. The counts above
   say how many fit. Then 1.9 to 1.12.
