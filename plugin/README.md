# Refract for Calcite

The development build targets **Calcite 26.4.1, protocol 779** with the native connection
heap from [ellipog/calcite#1329](https://github.com/ellipog/calcite/pull/1329).
The SDK is pinned to
[`e62cab00`](https://github.com/TrygveDev/calcite/commit/e62cab00a8bf5fb676e45d4d65093b395d7d063d).
The one-file install uses [Calcite #1368](https://github.com/ellipog/calcite/pull/1368).
Stock builds without the connection heap cannot run this plugin.

## Install the bundle for your OS and CPU

Stop Calcite, drop **refract.calcite** directly into `plugins/` and restart. If you
used the earlier `plugins/+raw_packets/` test folder, move the bundle out of it.
Keep only one copy. With default settings Calcite grants the requested `raw_packets`
access, including login frames. An explicit denial prevents Refract from loading.

If you use `require-trusted-plugins=true`, review the native binary before adding
`refract` to `trusted-plugins` in `calcite.properties`. A capability grant alone
cannot authorize an untrusted native library in strict mode.

## Older builds with connection heaps

For a host predating #1368, merge the following
section into `plugins/capabilities.toml`, preserving other plugins and avoiding a duplicate
`[plugins.refract]` table.

```toml
# Refract needs access to raw frames on connections it translates.
[plugins.refract]
grant = ["raw_packets"]
```

The sample grants only raw packet access and leaves the server's time limits intact.
The [join tests](../docs/dev/ROADMAP.md#one-file-install) cover both the original
10 ms frame limit and the 20 ms translator allowance merged in Calcite #1341.
Start Calcite and check for
`Loaded plugin refract` and `Refract native translator for protocol 779`.
Use the normal server address. No forwarding or extra listener is needed.

Keep the server's existing authentication policy. For online login from 1.8 through 26.3,
the host also needs the full legacy exchange developed for
[Calcite #1350](https://github.com/ellipog/calcite/pull/1350). The first revision
of that change supports only 26.2 and 26.3.
On hosts without that exchange, Refract refuses those online joins before
session lookup. Offline joins continue to work. See [compatibility](../docs/dev/CALCITE_LIMITS.md).

## Build

Use Calx `0.1.0-nightly.202612201104`, Bash, Git and a Calcite executable with the host changes
above. From the Refract repository root:

```sh
CALCITE=/absolute/path/to/calcite bash plugin/build.sh
```

The script fetches the pinned SDK, builds a safe-only plugin with interrupt polling,
and packs `build/plugin/refract.calcite` for the local OS and CPU. No compiler is needed to install it.

## Verify

```sh
npm ci --prefix tests/harness
export REFRACT_CALCITE=/absolute/path/to/calcite
node plugin/check.mjs
node tests/harness/bin/refract-e2e.js --task direct --clients 1.15,1.19,1.21.4,26.1
node upstream/check-online.mjs --calcite "$REFRACT_CALCITE" --calcite-src /path/to/calcite-source
```

The last command uses a local session service. The [testing guide](../docs/dev/TESTING.md)
covers the full matrix and optional `--bot` scenarios. The test servers bind to loopback.
