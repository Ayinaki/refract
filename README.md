![Refract — Many versions. One server. Three client versions connect to one Calcite server.](assets/brand/banner.svg)

# Refract

Refract is a native Calx plugin for [Calcite](https://calcitemc.com). Minecraft Java clients
connect to the usual server address. Refract translates packets inside Calcite. There is no
separate process, forwarding secret or extra port.

## Install

On a Calcite 26.4.1 build with [connection heaps](https://github.com/ellipog/calcite/pull/1329)
and [packet folder support](https://github.com/ellipog/calcite/pull/1333), drop **one**
`refract.calcite` into `plugins/+raw_packets/` and restart. Placing it there grants
access to raw network packets. Keep your existing server address and authentication settings.

These are development builds. See the [install guide](plugin/README.md) for the exact
requirements, platform builds and the fallback for servers with only the first change.

## Compatibility

[![Refract client compatibility on Calcite 26.4.1. Open the table for every release and protocol.](assets/compatibility.svg)](docs/COMPATIBILITY.md)

[All client releases and test results](docs/COMPATIBILITY.md) · [How the chart updates](docs/dev/TESTING.md#recording-compatibility)

Green means every protocol in that version family passed the indicated test. A fraction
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

Refract is an independent MIT implementation. It shares no code or mapping data with
ViaVersion, ViaBackwards or ViaRewind.

## Contributing

Read [docs/dev/ARCHITECTURE.md](docs/dev/ARCHITECTURE.md) and
[docs/dev/AGENT_GUIDE.md](docs/dev/AGENT_GUIDE.md) first.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Refract is not an official Minecraft product. It is not approved by or associated with Mojang or
Microsoft, and contains no Mojang code or assets.
