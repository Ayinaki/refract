# Proposals for Calcite's plugin API

Three changes that are too large, or too much a matter of design, to send as a pull request
without asking first. Nothing here has been sent to Calcite. Read with
[README.md](README.md), which has what was checked and how. All references are to Calcite
`main` at `05aaf2bd`.

They are ordered as in the README: state first, because it decides how the plugin is built.

## 1. State a translator keeps for a connection

### Today

A plugin's heap is reset after every call. What a translator keeps for a connection goes
through two calls: `connection_state_read(connection)` gives the whole buffer and
`connection_state_write(connection, data)` replaces it, at most 256 KiB (`MAX_CONN_STATE` in
`src/plugin/net_hooks.calx`).

For a frame call that reads and writes its state, the buffer is copied three times: into the
call's snapshot of the connection (`Network.conn_snapshot` copies `ConnHooks.plugin_state` for
every net call, whether the plugin reads it or not), into the plugin (`connection_state_read`
in `src/plugin/host.calx`), and back (`connection_state_write`). This is read from the source;
the cost was not measured.

### Why it matters to Refract

The engine gives every step its own typed storage per connection (`engine/session.calx`,
`Session.instances`), and the protocol state of every node in the chain. In the proxy those are
ordinary values that live as long as the connection. In the plugin they would have to be written
to bytes at the end of every call and read back at the start of the next, so:

- every step's storage needs a serializer, which no step has today;
- the cost of a call grows with what the whole chain keeps, not with what the packet touches. A
  step that tracks entities or chunk sections for an old client keeps far more than the few
  bytes `s778_779` needs, and a client gets hundreds of frames a second;
- 256 KiB is a hard ceiling on the whole chain's state.

### Option A: read and write a range

```c
// Reads `len` bytes of the plugin's state for `connection` from `offset`. Short if the state ends first.
int32_t calcite_v1_connection_state_read_at(uint64_t ctx, uint64_t connection, uint32_t offset, uint32_t len,
                                            uint8_t* out_ptr, size_t out_cap);
// Writes `data` at `offset`, growing the state to fit, up to the limit.
int32_t calcite_v1_connection_state_write_at(uint64_t ctx, uint64_t connection, uint32_t offset,
                                             const uint8_t* data_ptr, size_t data_len);
```

With these, the host no longer needs the state in each call's snapshot, and a call pays for the
bytes it touches. The limit could then rise (say to a few MiB, set per plugin in
`plugins/capabilities.toml`). The model stays what it is: bytes owned by the host, freed with the
connection, nothing of the plugin's alive between calls.

- For Calcite: two functions, a change to how net calls bind a connection's state, and the
  existing rules (budget, `closed` calls read-only, queued writes visible to later reads in the
  same call) carried over to ranges. Small risk.
- For Refract: steps still need serializers, but each step can own a fixed range and touch only
  that.

### Option B: a heap that lives as long as the connection

A connection claimed with a new flag gets a heap of its own for the claiming plugin. Frame calls
for that connection run in it, it is not reset between calls, and it is freed whole when the
connection closes. The plugin keeps one root value for the connection:

```c
// connection_translate(connection, client_protocol, TRANSLATE_FLAG_OWN_LOGIN | TRANSLATE_FLAG_KEEP_HEAP)
int32_t calcite_v1_connection_root_set(uint64_t ctx, uint64_t connection, uint64_t root);
int32_t calcite_v1_connection_root(uint64_t ctx, uint64_t connection, uint64_t* out_root);
```

- For Refract: the engine's `Session` works as it does in the proxy. No serializers, no copies.
- For Calcite: much more. A memory limit per connection and what happens at it, what a fault or
  a budget overrun leaves behind (free the heap and close the connection, which is what a
  failed frame call does already), how a safe-only Calx plugin holds a value across calls
  without `unsafe`, and what a WASM plugin does, which has one linear memory. Reload is already
  refused while a plugin translates a live connection.

### What I would ask for

Option A, as the change that fits the API as it is. And ask whether something like B is wanted
at all, since it decides whether the engine's storage has to become serializable.

## 2. Telling a translator its login was let through

### Today

With `TRANSLATE_FLAG_OWN_LOGIN`, the translator calls `connection_login_complete` and hears
nothing more about it:

- with `enter_configuration` 1 (the default), Calcite's first configuration frame shows the login
  was let through;
- with `enter_configuration` 0, nothing does. Calcite waits for `login_acknowledged`, which the
  client only sends once the translator has told it the login is over. So the translator has to
  answer its client before Calcite has decided;
- a refusal comes as a clientbound `login_disconnect` frame in either case.

The pull request in README item 1 makes the early answer safe when Calcite's checks wait. What
is left is the refusal: a client that was told the login is over and is then refused (banned,
not on the whitelist, server full after the wait) is in configuration, so the translator must
remember it has answered and turn Calcite's `login_disconnect` into a configuration
`disconnect`. That works, but every translator has to know to do it.

### Sketch

One more value for a frame call's direction, beside `FRAME_DIRECTION_CLOSED`:

```
FRAME_DIRECTION_ACCEPTED = 3   // the login this plugin completed was let through
```

Calcite makes the call from `Network.finish_login` for a connection with
`TRANSLATE_FLAG_OWN_LOGIN`, in state login, with the profile as Calcite resolved it (the same NBT
compound `connection_login_complete` takes, `uuid` and `properties` filled in) as the packet
body. The translator sends its client the end of the login from this call, with `frame_emit`,
and no earlier.

- For Calcite: one enumerator and one call site. No new function. A plugin built for 1.3 gets a
  direction it does not know: it has to be safe to ignore, which it is if such plugins already
  ignore directions other than 0, 1 and 2. That needs a look at the SDK's samples.
- For Refract: the translator answers its client after the verdict, with the UUID Calcite gave
  the player. No early answer, so nothing to hold back and no refusal in the wrong state.
- The alternative is to hand the translator the `login_finished` Calcite would have sent, as an
  ordinary clientbound login frame. It needs no new enumerator, but it changes what 1.3
  documents (a translator that owns the login is sent no login packets), so it would have to be
  opted into.

## 3. A frame call over its budget

### Today

A clientbound frame call gets the plugin's tick budget (`Budget.Frame`, 10 ms by default). Past
it the call is a fault: the client is disconnected, and five faults within a minute disable the
plugin, which closes every connection it translates. The operator can raise the budget per
plugin (`tick-budget-ms` in `plugins/capabilities.toml`).

Failing closed is right for a translator: a frame it did not translate is not something its
client can read. Two things could still be better:

- one packet type that is slow for one kind of client (say a full chunk for a 1.8 client) takes
  five reconnects to disable the plugin for everyone;
- the tick budget is sized for event handlers, and a translator's work per frame is of a
  different kind.

### Sketch

- A `frame-budget-ms` of its own beside `tick-budget-ms`, defaulting to the tick budget.
- Frame faults close the connection as now, but count toward disabling the plugin on their own,
  larger, limit.

### What I would do first

Nothing upstream. Refract has no numbers yet for what its steps cost per frame in the plugin.
Measure a real chain first (a 1.21 client through the plugin, chunks included), then ask with
numbers, or find that 10 ms is plenty.

## Not proposed

- **Clients from before 1.7.** Calcite answers a legacy ping itself before any plugin call
  (`classify_details` in `Network.serve_after_read`), and its handshake reader expects the 1.7
  layout. Reaching those clients needs a hook before the handshake is read. Too far down the
  chain to design now.
- **`registry_remap_fallback`.** It exists and Calcite tests it. Refract has not used it yet, so
  there is nothing to ask.
