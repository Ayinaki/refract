## Play together across Minecraft versions

Refract translates Minecraft Java packets inside Calcite. A 1.8 player and a 26.4.1 player can join the same world. Players use their usual address and vanilla clients. Calcite handles authentication and access checks.

## Install

1. Use Calcite 26.4.1 with plugin API 1.7 and legacy login support (Calcite #1350 or newer).
2. Stop the server and put one copy of `refract.calcite` in `plugins/`.
3. Restart the server. Look for `Loaded plugin refract` in the log.

The plugin requests `raw_packets` to translate traffic, `net_http` and `files` to fetch Minecraft's newer textures from Mojang once and keep them, and `persistence` to notice if that has stopped. Default Calcite settings grant these automatically. Servers with strict trust settings need explicit approval for native code. No proxy or extra port is required.

## Compatibility

This first release targets 52 Java protocols from 1.8 to 26.4.1 on a 26.4.1 server. Older clients see substitutes for newer blocks, items and mobs. Clients through 1.16.5 see only the bottom 256 blocks of a dimension. Some interfaces, animations and interactions differ from a native client. Test your world's builds and gameplay before a production rollout.

## Newer textures on older clients

With a small resource pack, players on 1.14 and newer see every newer item as itself instead of a substitute, and some newer blocks. The server gets the textures from Mojang on its first start. Until Calcite can serve the packs itself, you need a web address for them. [How to set it up](https://github.com/TrygveDev/refract/blob/main/plugin/README.md#newer-textures).

**For 1.8 players this is off by default**, because of a bug in Minecraft 1.8's own client (1.8.7 to 1.8.9, fixed by Mojang in 1.9). The game crashes when a player accepts any server's resource pack and has no folder named `server-resource-packs` in the game folder. Making that empty folder once prevents it. If your players know this, turn it on with `newer_textures_1_8`.

[Compatibility matrix](https://github.com/TrygveDev/refract/blob/main/docs/COMPATIBILITY.md) · [Known limits](https://github.com/TrygveDev/refract/blob/main/docs/dev/CALCITE_LIMITS.md) · [Report a problem](https://github.com/TrygveDev/refract/issues)

Refract is an independent, open-source Calx plugin under the MIT license.
