# xlate

The engine on the command line, for tests. [ARCHITECTURE.md](../../docs/dev/ARCHITECTURE.md)
describes its place; this file is the reference.

```
xlate --server <protocol> --client <protocol> --state <state> --bound <bound>
      [--reverse-out <file>] [--settings <toml>] [--strict]
```

| Option | Meaning |
|---|---|
| `--server` | The protocol the server speaks, such as `774`. |
| `--client` | The protocol the client speaks, such as `47`. |
| `--state` | The state both sides start in: `handshake`, `status`, `login`, `configuration` or `play`. `join` is where the plugin starts a chain, with both logins over: protocols from 764 on are in configuration and older ones in play. |
| `--bound` | Which way the packets on standard input go: `clientbound` or `serverbound`. |
| `--reverse-out` | A file for the packets the engine sends the other way. Left out, they are discarded. |
| `--settings` | The plugin's settings, written as in its `config.toml`: `--settings "true_heights = true"`. Left out, the defaults. |
| `--strict` | Refuse to start if any step of the chain leaves a packet unhandled. Without it such packets are dropped and reported. |

## Streams

- **Standard input:** packets going `--bound`, in the format of the side they come from: the
  server's protocol for `clientbound`, the client's for `serverbound`. Each packet is a VarInt
  length, a VarInt packet ID and the body. No compression, no encryption.
- **Standard output:** the translated packets going the same way, framed the same.
- **`--reverse-out`:** the packets handlers sent the other way, framed the same, in the order
  they were sent.

The whole stream goes through one translator, in order, so handlers that keep state work and
packets that change the protocol state (the handshake, the login's `success`, and so on) change
it for the packets after them. With `--state handshake` the first packet must be the handshake.

## Problems

Standard error gets one JSON object per line.

For a problem with one packet:

```json
{"kind":"unhandled","packet":1,"step":"s047_107","protocol":107,"state":"play","bound":"clientbound","id":12,"name":"boss_bar","message":"no step handles this packet; it was dropped"}
```

| Field | Meaning |
|---|---|
| `kind` | `handler_failed`, `unhandled`, `unknown_packet`, `unknown_name`, `malformed` or `runaway`. `engine/pipeline.calx` describes each under `ProblemKind`. |
| `packet` | The number of the input packet it came from, counted from 0. |
| `step` | The step it happened in, or empty. |
| `protocol`, `state`, `bound`, `id`, `name` | The packet as it was where the problem happened, which after an earlier step is not how it was on input. |
| `message` | What went wrong, for a person. |

For everything else: `{"kind": ..., "packet": ..., "message": ...}`, where `packet` is -1 if no
packet is meant.

| `kind` | Meaning |
|---|---|
| `close` | A handler asked for the connection to be closed. `message` is the reason. Not a failure. |
| `unframeable` | A translated packet is too long for a frame and was left out. |
| `bad_input` | The input isn't a stream of frames, or ends inside one. Translation stopped there. |
| `chain` | The translator couldn't be made. `message` names the gap. |
| `usage` | A bad `--state` or `--bound`. |
| `reverse_out` | The `--reverse-out` file couldn't be written. |

## Exit status

| Status | Meaning |
|---|---|
| 0 | No handler failed. Packets may still have been reported as unhandled. |
| 1 | A handler failed, or the input was bad. |
| 2 | The arguments were wrong or the chain couldn't be built. Nothing was translated. |

## Building and testing

```
calx test tools/xlate/xlate.calx
calx build --release tools/xlate/xlate.calx
```

The binary lands next to the source and is not committed.
