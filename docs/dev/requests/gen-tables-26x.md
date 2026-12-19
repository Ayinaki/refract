# Requests from the 26.x table regeneration (gen/tables-26x)

## For tools/supplement: the `dispense_behavior` data component's layout

`data/supplement/pc/26.4/protocol.json` and `26.4.1/protocol.json` give the item component
`dispense_behavior` (data component type 45) no layout: it is missing from `SlotComponent`'s
switch, so minecraft-protocol reads it as `void`. `data/supplement/README.md` says why: "persistent
only: the jar has no stream codec for it, so it is never sent", and lists it under "Unconfirmed
layouts".

The evidence points the other way:

- The supplement's own 26.4 file gives the seven other components that have no stream codec of
  their own (`custom_data`, `intangible_projectile`, `map_decorations`, `debug_stick_state`,
  `recipes`, `lock`, `container_loot`) the layout `anonymousNbt`: a component without a stream
  codec is sent as its codec's network NBT.
- Calcite main (`29d55d1`), `src/registry/streams.calx`, puts `dispense_behavior` in that same
  list: "The types with no stream codec of their own send their codec's NBT".
- `docs/steps/notes/s777_778.md` ("Shared type changes", item stacks) says the same, from the
  jar.

If that is right, an item whose components add `dispense_behavior` fails to parse with the
supplement's data, and `validate` and everything built on these layouts misread the rest of its
packet. Please check it against the jar (the data component type builder's fallback stream codec)
and, if so, give it `anonymousNbt` in 26.4 and 26.4.1 and correct the README. Nothing in
Refract's code reads item components yet, so there is no workaround to make.

## For the step notes (docs/steps/notes/s777_778.md)

Lines 20 to 22 say the supplement's 26.4 `protocol.json` "leaves out the login packet bodies and
misses several of the changes below". Checked against the merged data and the regenerated diff
(`docs/steps/diff/s777_778.md`):

- The login bodies are there: clientbound `key` (salt, server ID, public key,
  `shouldAuthenticate`), `apply_options`, `success` ending with the options byte; serverbound
  `encryption_begin` (vanilla `key`: public key, 32-byte signature) and `options_applied`.
- Of the changes the note lists, the diff shows `transfer` (both states), `declare_commands`
  (parser IDs, properties, suggestions) and its move into configuration, `explosion`,
  `add_entity_motion`, the spawn info of `login` and `respawn`, `sync_entity_position` with
  `headYaw` and `PositionPath`'s `startImmediately`, the stepped moves' `startImmediately`, the
  particle options of `bubble_column_up` and `current_down`, the particle and data component
  renumbering, and the zombie family's metadata in `entities.json`. The handshake host's length
  limit is not something `protocol.json` records.
- The one disagreement is `dispense_behavior`, above.

The sentence was not changed here, since part of it may hold. Once the `dispense_behavior`
question is settled, it can say which. The matching sentence in `s778_779.md` was stale (the
generated diff shows one changed packet, serverbound `set_game_rule`) and is corrected in this
pull request.

## For the harness owner

`docs/dev/TESTING.md` still says that 776 to 779 have no data and that `validate` refuses them.
It reads them from `data/supplement/pc` now: synthesized packets of every state and bound of 776
to 779 pass `xlate` unchanged and then `validate`, and the 26.4.1 capture passes `xlate` 779 to
779 byte for byte.

## For the roadmap owner

Work queue item 1 is done with this pull request: the packet tables and registry mappings cover
26.2 to 26.4.1, and the proxy carries a 26.4.1 client through the engine. In the waves:

- "Packet tables and structural step diffs": no data now only for 485.
- "Registry tables and mappings": every step to 26.4.1.
- "Version data for 26.2 to 26.4.1": done (#13).
- "Proxy": Calcite's 26.4.1 bot plays through it, through the engine; a 1.21.4 bot logs in and
  configures, and fails at play's `login` packet in the stub steps `s777_778`, `s776_777` and
  `s775_776`.
