# Refract for Calcite

The development build targets **Calcite 26.4.1, protocol 779** with the native connection
heap from [ellipog/calcite#1329](https://github.com/ellipog/calcite/pull/1329).
The tested server and SDK revision is
[`e62cab00`](https://github.com/TrygveDev/calcite/commit/e62cab00a8bf5fb676e45d4d65093b395d7d063d).
A server with a different API change bearing the same minor version may lack this hook.

## Install the package for your OS and CPU

Stop the server first. A fresh-server ZIP contains two entries under `plugins/`.
Extract it in the server root **only if you have no existing capabilities file**.
Doing so grants this plugin access to raw packets, including login frames.

For an existing server, put `refract.calcite` in `plugins/`. Merge the following
section into `plugins/capabilities.toml`, preserving other plugins and avoiding a duplicate
`[plugins.refract]` table.

```toml
# Refract needs access to raw frames on connections it translates.
[plugins.refract]
grant = ["raw_packets"]
tick-budget-ms = 25
```

Calcite requires an explicit raw packet grant. The sample gives Refract 25 ms because
the default 10 ms sometimes expired during login or chunk delivery under load.
It does not change other plugins' budgets. Start Calcite and check for
`Loaded plugin refract` and `Refract native translator for protocol 779`.
Use the normal server address. No forwarding or extra listener is needed.

Keep the server's existing authentication policy. Older clients that cannot perform
the server's online login are refused. See [compatibility](../docs/dev/CALCITE_LIMITS.md).

## Build

Use Calx `0.1.0-nightly.202612201104`, Bash, Git and a Calcite executable from the commit
above. Python 3 is optional and adds the fresh-server ZIP. From the Refract repository root:

```sh
CALCITE=/absolute/path/to/calcite bash plugin/build.sh
```

The script fetches the pinned SDK, builds a safe-only plugin with interrupt polling,
and packs `build/plugin/refract.calcite` for the local OS and CPU. The matching ZIP
is `build/plugin/refract-<os>-<arch>-fresh-server.zip`. No compiler is needed to install it.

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
