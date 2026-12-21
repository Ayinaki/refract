## Play together across Minecraft versions

Refract translates Minecraft Java packets inside Calcite. A 1.8 player and a 26.4.1 player can join the same world. Players use their usual address and vanilla clients. Calcite handles authentication and access checks.

## Install

1. Use Calcite 26.4.1 with plugin API 1.7 and legacy login support (Calcite #1350 or newer).
2. Stop the server and put one copy of `refract.calcite` in `plugins/`.
3. Restart the server. Look for `Loaded plugin refract` in the log.

The plugin requests `raw_packets` to translate traffic. Default Calcite settings grant this automatically. Servers with strict trust settings need explicit approval for native code and packet access. No proxy or extra port is required.

## Compatibility

Refract supports 52 Java protocols from 1.8 to 26.4.1 on a 26.4.1 server. Older clients see substitutes for newer blocks, items and mobs. Clients through 1.16.5 see 256 blocks of the overworld's height, and a setting picks which. Some interfaces, animations and interactions differ from a native client. Test your world's builds and gameplay before a production rollout.

[Compatibility matrix](https://github.com/TrygveDev/refract/blob/main/docs/COMPATIBILITY.md) · [Known limits](https://github.com/TrygveDev/refract/blob/main/docs/dev/CALCITE_LIMITS.md) · [Report a problem](https://github.com/TrygveDev/refract/issues)

Refract is an independent, open-source Calx plugin under the MIT license.
