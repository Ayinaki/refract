# Building Refract

For the plugin's code see [ARCHITECTURE.md](ARCHITECTURE.md), and for its tests [TESTING.md](TESTING.md). How a server owner installs and
sets it is in [the guide](../../plugin/README.md).

The SDK and the test server come from [Calcite at 3947633f](https://github.com/ellipog/calcite/commit/3947633f65b4e569dd16194a44567f8d00e2f08e),
plugin API 1.8, pinned in `plugin/get-sdk.sh`. An older Calcite can't load the plugin.

## Build

Use Calx `0.1.0-nightly.202612201104`, Bash, Git and a Calcite executable built from that
commit or a newer one. From the Refract repository root:

```sh
CALCITE=/absolute/path/to/calcite bash plugin/build.sh
```

The script fetches the pinned SDK, builds a safe-only plugin with interrupt polling,
and packs `build/plugin/refract.calcite` for the local OS and CPU. No compiler is needed to install it.

To package both x64 platforms, build the Linux plugin with the pinned compiler and
SDK from the same source revision. Rename the compiled library to `linux-x64.so`
and pass its path to `bash plugin/build.sh /path/to/linux-x64.so` on Windows.
The script includes both libraries, the directory listing, license and notices.
Test the resulting archive on each platform before publishing.

## Verify

```sh
npm ci --prefix tests/harness
export REFRACT_CALCITE=/absolute/path/to/calcite
node plugin/check.mjs
node plugin/debug-check.mjs --task debug-mode    # debug mode off, on and with the trace
node tests/harness/bin/refract-e2e.js --task direct --clients 1.15,1.19,1.21.4,26.1
node upstream/check-online.mjs --calcite "$REFRACT_CALCITE" --calcite-src /path/to/calcite-source
```

The last command uses a local session service. The [testing guide](TESTING.md)
covers the full matrix and optional `--bot` scenarios. The test servers bind to loopback.

## Adding a setting

1. Add one `Setting` to `catalog()` in [`engine/settings.calx`](../../engine/settings.calx): its key,
   its default (`Value.Flag`, `Value.Number` with `min` and `max`, `Value.Names` or `Value.Text`) and the comment
   operators see above it. The file, its parsing and its warnings follow from that entry.
2. Read it. In a step's handler, use `ctx.flag("key")`, `ctx.number("key")`, `ctx.names("key")` or
   `ctx.text("key")`; in the plugin, use the same methods on `Settings`. The values are fixed for the whole connection. A read
   searches the catalog by name, so a handler that runs often should read once, at the login packet
   for example, and keep the answer in the step's storage. A key the catalog lacks, or one of
   another type, panics: cover the read with a test.
3. Add a row to the table in [the guide](../../plugin/README.md#settings).

In a test, `translator.configure(Settings.read(String("key = true")))` sets it for one connection.
Without that call a translator has the defaults.

