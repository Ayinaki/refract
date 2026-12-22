![Refract. Many versions. One server. A beam of light enters a prism and leaves as four bands: 1.8, 1.12.2, 1.16.5 and 1.21.4.](assets/brand/banner.svg)

# Refract

Players on **Minecraft Java 1.8 to 26.4.1** on one [Calcite](https://calcitemc.com) 26.4.1 server. Refract is a plugin in one file. Your players
install nothing and join on the address they always use.

## Install

1. Use **Calcite 26.4.1**, the nightly build of 22 December 2026 or a newer one.
2. Stop the server and put [**refract.calcite**](https://github.com/TrygveDev/refract/releases/download/v0.1.0/refract.calcite) in `plugins/`.
3. Start the server.

That's it. No proxy, no extra port, nothing to set. **[The guide](plugin/README.md)** says what your players see, what doesn't work yet, and what to do with a resource pack of
your own, a Velocity proxy or a slow server.

> The file to download is [0.1.0](https://github.com/TrygveDev/refract/releases/tag/v0.1.0), for Linux x64 and Windows x64. This page is about the next version: 0.1.0 has none of the newer textures
> yet, nor what was put right after 21 December 2026.

## What players see

Everyone plays in the same world. What a game doesn't know is shown as the closest thing it has, under its real name: leaf litter is a dead bush on 1.8.

With a small resource pack that your server makes and hands out by itself, players see many newer things as they are: **every newer item on 1.14 and newer**, on 1.9 to
1.13.2 most of those that aren't blocks, and many [newer blocks](docs/BLOCK_LOOKS.md) on some versions. The game asks each player once, and who says no plays on without. On 1.8
[each player turns it on themselves](plugin/README.md#newer-textures-on-18), because of a bug in that game.

[By version](plugin/README.md#what-your-players-see) · [Every item](docs/ITEMS.md) · [Every block with its own look](docs/BLOCK_LOOKS.md) · [Every mob](docs/ENTITIES.md) · [Every sound](docs/SOUNDS.md) · [Every window](docs/WINDOWS.md) · [What doesn't work yet](plugin/README.md#what-doesnt-work-yet)

## Compatibility

[![Refract client compatibility on Calcite 26.4.1. Open the table for every release and protocol.](assets/compatibility.svg)](docs/COMPATIBILITY.md)

A check mark means that every version of that family passed. A fraction counts those that did. The player in these tests is a bot, and online login uses a login service
of our own. Mojang's own game has joined and stayed on all 52 versions of the protocol from 1.8 to 26.4.1, without an account. With a real account it joined on 26.3, 26.2, 1.21.10 and 1.21.1.
[The table](docs/COMPATIBILITY.md) has every version, and which ones were played in Mojang's own game.

## How it works

![A player on 1.8 says hi. The message goes through the prism to the 26.4.1 server and out to players on 1.12.2, 1.16.5 and 1.21.4.](assets/brand/refract.gif)

Refract runs inside Calcite. It has one small translator, called a step, between each protocol and the next. Packets from
a client pass the steps between its version and the server's. Packets to the client take them in
reverse. A packet that needs no change goes through untouched.

![A 1.8 client passes 51 steps to reach Calcite 26.4.1, a 1.12.2 client 41, a 1.16.5 client 25 and a 1.21.4 client 10.](assets/brand/how-it-works.svg)

Refract is an independent MIT implementation. It shares no code or mapping data with
ViaVersion, ViaBackwards or ViaRewind.

## Contributing

Read [ARCHITECTURE](docs/dev/ARCHITECTURE.md) and [AGENT_GUIDE](docs/dev/AGENT_GUIDE.md) first, then [how to build it](docs/dev/BUILDING.md). What is left to do is in the
[roadmap](docs/dev/ROADMAP.md).

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Refract is not an official Minecraft product. It is not approved by or associated with Mojang or
Microsoft, and contains no Mojang code or assets.
