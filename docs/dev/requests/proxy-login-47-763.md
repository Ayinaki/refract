# Requests from the proxy's logins for 47 to 763

## For step `s763_764`: the contract the proxy gives it

A client before 1.20.2 (763 and older) has no configuration state. Calcite (764 and newer)
configures after its login. The proxy runs both logins itself, then hands the engine a chain
whose two ends are in different states. This is what the step can rely on and what it must do,
in the down direction (server 764 or newer, client 763 or older). The notes for the step
(`docs/steps/notes/s763_764.md`, "Behaviour the wire format does not show") say what each
packet means; this file says what the proxy does around them.

### What the proxy does

1. **Logins.** It logs the client in, in the client's own protocol (`proxy/login/client.calx`):
   hello, the RSA exchange and session check in online mode, `compress` (compression on at once),
   then `success` in the client's layout. It logs into the backend itself
   (`proxy/backend.calx`): hello, the answer to `velocity:player_info`, compression, the
   backend's `success`/`login_finished`, then **its own `login_acknowledged`**. No login packet
   of either side passes through the engine.
2. **Node states.** It builds one `Translator` (lenient) for the connection and sets, before
   the first packet (`proxy/bridge.calx`, `Translator.set_node_state`):
   - every node whose protocol is 764 or newer: **Configuration**, both bounds;
   - every node older than 764: **Play**, both bounds.

   So at `s763_764` the `lo` side (node 763) is in Play both ways, and the `hi` side (node 764) is
   in Configuration both ways.
3. **Order.** Every packet the backend sends after its login, from the first configuration
   packet on, goes to `Translator.clientbound` in the order it came. Every packet the client
   sends after `success` goes to `Translator.serverbound`. Backend packets that come before the
   client's `success` is sent are held (up to `proxy.max-queued-bytes`) and fed first. For these
   clients the proxy sends `success` as soon as the backend takes the player, so normally none are
   held.
4. **Output.** What the engine gives (`Routed.Forward` or `Output.to_client`/`to_server`) is
   sent as it is, framed, compressed and encrypted by the proxy. The proxy reads `Output.close`
   and ends the connection with that reason, and logs every `Output.problems` entry.
5. **Nothing more in configuration.** The proxy answers no configuration packet for the client:
   no `keep_alive`, `ping`, `finish_configuration`, `select_known_packs` or resource pack answer.
   It sends no `login_acknowledged` through the engine, and no `success` passes through it.
6. **Kicks and timeouts.** The login timeout stops at `success`. When the backend closes, or the
   proxy ends the connection, the client gets play's `kick_disconnect` with JSON text
   (`Bridge.kick`), because `client_state(Clientbound)` is Play. A configuration `disconnect`
   from the backend is not turned into a kick by the proxy: the step must translate it.

### What `s763_764` receives

- **Clientbound, in the `hi` side's Configuration state:** the 764 configuration packets, as the
  steps above it translate Calcite's down to 764: `custom_payload`, `disconnect`,
  `finish_configuration`, `keep_alive`, `ping`, `registry_data`, `resource_pack_send`,
  `feature_flags`, `tags`. Each step above handles its own era's configuration changes. Today
  `s765_766` is a stub and drops Calcite's `select_known_packs`, so Calcite waits and sends no
  `registry_data`. That is `s765_766`'s to fix, not this step's.
- **`finish_configuration`, clientbound:** the engine's trigger moves every node from the server
  down to node 764 to Play, clientbound, as the packet passes them. That includes node 764,
  **before** the step's handler runs. In the handler the `hi` side is in Play clientbound and
  still in Configuration serverbound.
- **Clientbound play packets** (764 layout), from the server's play `login` on.
- **Serverbound, in the `lo` side's Play state:** whatever the 763 client sends. A vanilla client
  sends nothing between `success` and play's `login` (inferred, see the notes). mineflayer sends
  nothing either. After `login` it sends its brand and settings as play packets.
- **Never:** `success`, `login_acknowledged` or any other login packet, and nothing in
  Configuration on the `lo` side (node 763 has no Configuration table).

### What `s763_764` must send

- **Toward the client** (`ctx.to_client`, named in node 763's **Play** table):
  - the 763 play `login`, built from the 764 `login` and the stored `registry_data` (written with
    an empty root name);
  - then the brand `custom_payload`, `feature_flags` and `tags` it held, as play packets, in the
    order they came;
  - a configuration `disconnect` as play's `kick_disconnect` (same JSON text). Nothing else
    addressed to the configuration state reaches the client.
- **Toward the server** (`ctx.to_server`, named in node 764's state at that moment):
  - `keep_alive` answers (same ID) and `pong` answers, in Configuration;
  - the serverbound `finish_configuration` when the server's arrives. The engine's trigger then
    moves node 764 and every node above it to Play, serverbound, and Calcite sends play's
    `login`;
  - whatever it decides for `resource_pack_send` (the notes discuss it).
- **Not** `login_acknowledged`: the proxy has sent it. Not `ctx.set_state` on the `hi` side to
  Configuration: it is there already.
- **Client packets before the translated `login`:** the step decides whether to drop them or
  forward them. A packet the step lets through by default (`same`) is renumbered by name into
  the state node 764 is in. A play `keep_alive` would reach Calcite as a configuration
  `keep_alive`. A name with no configuration packet is dropped and reported as `UnknownName`.
- **Reconfiguration** (`start_configuration` in play): the trigger moves the `hi` side's
  clientbound to Configuration as it passes. The step answers `configuration_acknowledged`
  toward the server (its trigger moves the serverbound side to Configuration), then handles the
  configuration as above. The proxy does nothing for it.

### What it can't rely on

- That `success` passes it. A host that feeds the login through the engine (`xlate`, tests)
  needs the step to handle `success` as the notes say. The proxy never does, so the step must work
  without having seen it.
- That the client is still in the login state. It is in Play from the first packet the step sees.

### Steps below 763

Through the proxy, every node older than 764 is in Play from the first packet on, both ways. No
step below `s763_764` ever sees a Login or Configuration packet.

### How `s763_764` meets it

The step was written to this contract unchanged (`docs/steps/notes/s763_764.md`, "The step in
this repository"). One decision the contract left open: `resource_pack_send` goes to the client at
once, as a play packet, because the vanilla 1.20.2 server waits in configuration for the answer
(1.20.2 jar), and the client's play `resource_pack_receive` reaches the server renumbered into
configuration, as above. The proxy in front of vanilla 1.20.2 and 1.20.4 servers carried a
mineflayer 1.20.1 client through login and a whole session with no change on the proxy's side.

### A stub for tests

None was needed. With `s763_764` as a stub, every configuration packet that reaches it has no
`lo` counterpart. Each is unhandled, dropped and logged as
`s763_764: <name> (<id>) in 764: no step handles this packet; it was dropped`. The client waits
in play. That is what the proxy's tests and runs show today (`proxy/README.md`, "What was shown,
and how").

## For engine core

`Translator.set_node_state(node, bound, state)` was added (`engine/pipeline.calx`, tested in
`engine/pipeline_test.calx`, `a_host_that_ran_the_login_sets_each_node`). The proxy needs it, and
nothing in the proxy's own folder could do the same job:

- `set_state` puts every node in one state.
- Feeding the backend's `success` through the engine does not help. It would move the nodes from
  764 on to Configuration only clientbound. Their serverbound side changes only when a
  `login_acknowledged` passes them, and that can only come from the client's end, where a 763
  client has no such packet. It could come from `s763_764` itself, but that step is not written.

The method is additive, ignores a node past the end of the chain, and changes nothing else.
