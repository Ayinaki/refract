# Offline gameplay for 26.2 through 26.4.1

Use the existing direct runner with explicit client versions. It dispatches
protocols 776–779 to a scripted client and leaves earlier releases on Mineflayer.
Build the [plugin](../../plugin/README.md), run `npm ci` in `tests/harness`,
and run this command from the repository root with `REFRACT_CALCITE` pointing
to a Calcite executable with the two host changes in the install guide.

```sh
node tests/harness/bin/refract-e2e.js --task modern-gameplay \
  --clients 26.2,26.3,26.4,26.4.1 --out modern-results.json
```

Each client gets a fresh offline server. Use the default 20-second idle and
stage timeout. The normal installation copies only `refract.calcite` into
`plugins/+raw_packets/`. Leave `REFRACT_EXPLICIT_GRANT` unset. Keep the full
summary, including failed attempts. Each client's directory contains the
packet trace, backend log and detailed stage report.

## What the client checks

The client uses the supplement's own protocol and registries for each release.
It decodes the actual outgoing handshake to record `announced`, checks packet
consumption in both directions, and handles immediate or deferred compression
according to the login packets. It advertises no known packs, so dimension
geometry comes from the server. The client reads both chunk biome resolutions
and checks ground using the block state palette at the player's coordinates.

One connection runs the same 18 stages as [the Mineflayer bot](lib/bot.js).
The stage report includes failed and unreached stages. The server log must
also confirm a clean departure and contain no translation or plugin budget
fault. In particular the scripted client checks the following.

- It answers teleports and chunk batches, walks east and checks for corrections,
  and matches the chat echo by both profile UUID and a random message.
- Dig and place must produce block updates. Two real inventory clicks move the
  dirt. An empty chest requests a fresh server view of both affected slots,
  independent of click prediction. The later container test opens a different
  chest holding five emeralds in slot zero.
- Entity spawn and metadata must show a nearby cow, sheep with wool color 14,
  named armor stand and dropped stack of three diamonds. Weather and clock,
  sign text, tab list, damage, death and respawn use the server console to
  arrange the scenario and clientbound packets to establish the result.
- Both dimension changes require respawn, position and loaded ground. The
  northward sprint requires at least 32 blocks, movement of the server view,
  new columns and non-air ground. The default idle requires a keep-alive and
  sends the reply before the client disconnects.

These checks exercise a direct offline protocol client. They do not cover
account authentication, rendering, or the vanilla physics engine. Movement
uses scripted per-tick increments and observes server corrections. The
separate online probe and Calcite's scenario bot serve other purposes.
