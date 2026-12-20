![Refract — Many versions. One server. Three client versions connect to one Calcite server.](assets/brand/banner.svg)

# Refract

Refract lets Minecraft clients of other versions join a [Calcite](https://calcitemc.com) server.
It translates the Java Edition protocol between versions, from 1.8 to 26.4.1, in native
[Calx](https://calxlang.com).

It plays the part that ViaVersion, ViaBackwards and ViaRewind play for Java servers. It is a
separate project written from scratch, and shares no code or mapping data with them.

> **Status: early development.** Nothing here is ready to run on a real server yet. See
> [docs/dev/ROADMAP.md](docs/dev/ROADMAP.md) for what works.

## What is in the box

| Part | Folder | What it is |
|---|---|---|
| Engine | `engine/` | The translation engine. Pure Calx, no I/O. One step per pair of adjacent protocol versions. |
| Proxy | `proxy/` | A standalone proxy in front of Calcite. Clients of any supported version connect to it. |
| Plugin | `plugin/` | A Calcite plugin built on the same engine. Today's plugin API limits it to neighbouring versions (see below). |
| Upstream | `upstream/` | The proposal and patches for the Calcite host API hooks a full in-process translator needs. |
| Tools | `tools/` | Data generation and a command-line translator for tests. |
| Tests | `tests/` | End-to-end harness that drives real bot clients of old versions through the proxy. |

## Why there is both a proxy and a plugin

Calcite's plugin API lets a plugin rewrite the handshake and most play packets, but not the login
state, and it cannot change the ID of a packet a client sends. Login changed completely in 26.4,
so a plugin alone cannot let a client older than 26.4 in. The details are in
[docs/dev/CALCITE_LIMITS.md](docs/dev/CALCITE_LIMITS.md).

The proxy has no such limit, so it carries the full version range. The plugin covers what the API
allows today and grows as the hooks proposed in `upstream/` land in Calcite.

## Building

You need the [Calx toolchain](https://calxlang.com/guide/install/).

```sh
calx test engine/refract.calx
```

## Contributing

Read [docs/dev/ARCHITECTURE.md](docs/dev/ARCHITECTURE.md) and
[docs/dev/AGENT_GUIDE.md](docs/dev/AGENT_GUIDE.md) first.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Refract is not an official Minecraft product. It is not approved by or associated with Mojang or
Microsoft, and contains no Mojang code or assets.
