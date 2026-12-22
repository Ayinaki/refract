# What each block does on each client

A client works out a lot about a block by itself: what the player bumps into, what they aim at, how long it takes to dig.
A block it doesn't have it works out from the stand-in it is shown, and where that differs from the server the player
notices: they are put back, or the block returns. This folder finds every such difference, for every block and version.

```sh
node tools/textures/facts/fetch.mjs <folder>      # 1.14.4 and newer, from Mojang's own clients
node tools/blocks/old-facts.mjs <folder>          # 1.8.9 to 1.13.2, from their servers
node tools/blocks/table.mjs build/xlate <folder>  # the counts, one column per version
node tools/blocks/table.mjs build/xlate <folder> --only 'lower for the client' --clients 47
node tools/blocks/digging.mjs build/xlate <folder>  # engine/gen/digging.*, or with --check whether they are up to date
```

The folder has to lie outside the repository. The first two need Java 25 and fetch from Mojang. The table takes ten seconds.

- **The facts are the games' own.** `OldBlockFacts.java` starts a server's registries and nothing else, puts each state alone at
  0 64 0 with air around it and asks for its boxes, hardness and tool. The old jars have no names, so it finds each method by
  its types and by blocks whose answer is known. The boxes of 1.8.9 were compared with those read from the client by hand:
  1,382 of 1,394 states are the same, and the other twelve are anvils, which that reading had not turned.
- **What the client is shown** comes from the real chain, through `xlate`. From 1.17 on the tools come from the tags the chain sends.
- **A class says what differs, not how bad it is.** A block that is lower, narrower or not solid for the client puts the player back:
  the server takes no move into a shape that wasn't touched before. One that is higher or solid only for the client is just in the
  way. The survival stage `stand` walks over and into one of each.
- Before 1.13 the client works out connections, corners and doors from the blocks around, so those states are left out.
- Digging is compared for a diamond tool of the server's kind and for the bare hand. "Too early" is less than 0.7 of the
  server's time, "too slow" more than half as much again.

## The digging speed

`digging.mjs` writes how hard every block state of every version is and which tools dig it, for `engine/dig_speed.calx`. The
engine compares the server's block with the one the client is shown while it runs, so a new stand-in needs no new
table. Run it again for a new version of the game. The table still counts "too early" and "too slow" by what the client does by
itself, without the help.
