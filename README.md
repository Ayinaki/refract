![Refract. Many versions. One server. A beam of light enters a prism and leaves as four bands: 1.8, 1.12.2, 1.16.5 and 1.21.4.](assets/brand/banner.svg)

# Refract

Refract is a native Calx plugin for [Calcite](https://calcitemc.com). Minecraft Java clients
connect to the usual server address. Refract translates packets inside Calcite. There is no
separate process, forwarding secret or extra port.

## Install

[Download **refract.calcite** for Linux x64 and Windows x64](https://github.com/TrygveDev/refract/releases/download/v0.1.0/refract.calcite).
Stop Calcite, put the file in `plugins/` and restart. Keep your server address and
authentication settings. Players don't need a mod.

Use **Calcite 26.4.1** with plugin API 1.12: any nightly build newer than 22 December 2026.
The first release targets [Calcite main at 65934228](https://github.com/ellipog/calcite/commit/65934228c9394d88e962f681c6020c9caa084b75).
See the [install guide](plugin/README.md) for strict mode and supported builds.

## How it works

![A player on 1.8 says hi. The message goes through the prism to the 26.4.1 server and out to players on 1.12.2, 1.16.5 and 1.21.4.](assets/brand/refract.gif)

Refract has one small translator, called a step, between each protocol and the next. Packets from
a client pass the steps between its version and the server's. Packets to the client take them in
reverse. A packet that needs no change goes through untouched.

![A 1.8 client passes 51 steps to reach Calcite 26.4.1, a 1.12.2 client 41, a 1.16.5 client 25 and a 1.21.4 client 10.](assets/brand/how-it-works.svg)

## Compatibility

[![Refract client compatibility on Calcite 26.4.1. Open the table for every release and protocol.](assets/compatibility.svg)](docs/COMPATIBILITY.md)

[All client releases and test results](docs/COMPATIBILITY.md) · [Every item](docs/ITEMS.md) · [Every entity](docs/ENTITIES.md) · [Every window](docs/WINDOWS.md) · [How the chart updates](docs/dev/TESTING.md#recording-compatibility)

A check mark means every protocol in that version family passed the indicated test. A fraction
counts the passing protocols. Online login uses a local session service.

On Calcite 26.4.1, one representative client for each of the 52 Java protocols from
1.8 through 26.4.1 has passed both the 18 offline gameplay stages and the local
online login tests. The development server includes the full 1.8–26.3 exchange
developed for [Calcite #1350](https://github.com/ellipog/calcite/pull/1350).
A signed-in account also joined on Vanilla 26.3 and Fabric 26.2, 1.21.10 and 1.21.1.
See [real-client checks](docs/dev/TESTING.md#real-client-checks) and the
[translation audit](docs/dev/TESTING.md#translation-audit).

The server must run the supported Calcite build. Old clients have limits on world
height, blocks, entities and controls. See [known limits](docs/dev/CALCITE_LIMITS.md).

### Newer textures

Players on 1.14 and newer can see every newer item as itself, and on some versions [many newer blocks](docs/BLOCK_LOOKS.md), with a
small resource pack made and handed out by your server from the textures it fetches from Mojang. On 1.9 to 1.13.2 it shows about 100
newer items that don't stack, such as copper tools and spears. See [more about it](plugin/README.md#newer-textures).

**For 1.8 this is off by default**, because of a bug in Minecraft 1.8's own client (1.8.7 to 1.8.9, fixed by
Mojang in 1.9): the game crashes when a player accepts any server's resource pack and has no folder named
`server-resource-packs` in the game folder. Making that empty folder once prevents it. The setting is
[`newer_textures_1_8`](plugin/README.md#newer-textures-on-18).

Refract is an independent MIT implementation. It shares no code or mapping data with
ViaVersion, ViaBackwards or ViaRewind.

## Contributing

Read [docs/dev/ARCHITECTURE.md](docs/dev/ARCHITECTURE.md) and
[docs/dev/AGENT_GUIDE.md](docs/dev/AGENT_GUIDE.md) first.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Refract is not an official Minecraft product. It is not approved by or associated with Mojang or
Microsoft, and contains no Mojang code or assets.
