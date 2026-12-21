![Refract — Many versions. One server. Three client versions connect to one Calcite server.](assets/brand/banner.svg)

# Refract

Refract is a native Calx plugin for [Calcite](https://calcitemc.com). Minecraft Java clients
connect to the usual server address. Refract translates packets inside Calcite. There is no
separate process, forwarding secret or extra port.

**Development build.** Requires a Calcite 26.4.1 server built with
[the connection heap change](https://github.com/ellipog/calcite/pull/1329).
The plugin targets server protocol 779. It cannot run on stock builds without that API.

## Install

- On a fresh server, extract the matching fresh-server ZIP into the server directory.
  This installs the native plugin and grants it raw packet access.
- If `plugins/capabilities.toml` already exists, copy only `refract.calcite` into `plugins/`
  and merge the [Refract section](plugin/capabilities.toml) into that file.
- Restart Calcite and check for `Loaded plugin refract`. Keep your authentication settings.

See the [build and install guide](plugin/README.md) for the SDK revision and smoke tests.

## Compatibility

| Clients | Evidence on Calcite 26.4.1 |
|---|---|
| 1.15 to 26.1 | Direct offline bot sessions. See the [matrix](docs/dev/ROADMAP.md). |
| 26.2 and 26.3 | Scripted offline login, configuration, teleport and chunk receipt. |
| 26.4 and native 26.4.1 | Login and play checks, including online mode with a local session service. |

Clients before 26.4 cannot complete online authentication yet. No real Mojang account has
been tested. Clients before 1.15, clients newer than 26.4.1, and older server protocols
are outside this build. Some old clients also need visual substitutions or have a lower
world ceiling. See [known limits](docs/dev/CALCITE_LIMITS.md).

Refract is an independent MIT implementation. It shares no code or mapping data with
ViaVersion, ViaBackwards or ViaRewind.

## Contributing

Read [docs/dev/ARCHITECTURE.md](docs/dev/ARCHITECTURE.md) and
[docs/dev/AGENT_GUIDE.md](docs/dev/AGENT_GUIDE.md) first.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Refract is not an official Minecraft product. It is not approved by or associated with Mojang or
Microsoft, and contains no Mojang code or assets.
