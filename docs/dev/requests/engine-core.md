# Requests from engine core

## For the roadmap owner

`docs/dev/ROADMAP.md` lists "Engine core" as in progress. With this pull request it is
unit-tested. Nothing in it is schema-checked or verified end to end yet: every step is a stub.

## For tools/datagen and data/supplement: packet names the engine relies on

The engine follows the protocol state by the names of the packets that change it
(`engine/pipeline.calx`, `trigger_of`):

| State and bound | Name |
|---|---|
| Handshaking, serverbound | `set_protocol` (the only packet; the engine reads it by position, ID 0) |
| Login, clientbound | `success` (`login_finished` is accepted too) |
| Login, serverbound | `login_acknowledged` |
| Configuration, both bounds | `finish_configuration` |
| Play, clientbound | `start_configuration` |
| Play, serverbound | `configuration_acknowledged` |

Supplement data for 26.2 to 26.4.1 must keep these names, or the table in `trigger_of` must
learn the new ones. `engine/refract.calx` has a test that fails if a protocol from 764 on lacks
one of them, so a regenerated table that breaks this is caught.

A chain cannot be built through a protocol without packet names. Today that is 485 and 776 to
779: `Translator.new` fails with `there are no packet names for protocol 485 (1.14.2)`. So no
chain crosses 1.14.2 and none reaches 26.2 or later until that data exists.

## For the proxy

- `Atlas` is not `Send`: it holds the steps' handlers. Make one per worker thread with
  `refract.atlas()`. Translators made from the same atlas share their tables.
- `Routed.Forward(new_id)` means the engine touched nothing. Forward the bytes you hold under the
  new ID. `engine/frame.calx` has `put_packet` for that.
- The engine rewrites the protocol number in the handshake and nothing else in it. Next state 3
  (transfer) is treated like 2 (login) and forwarded as it is.
- The status response is not translated by the engine: the protocol number and the version name
  in its JSON are the server's. Whether the proxy answers status itself or a step rewrites it is
  open.
- Compression and encryption are the proxy's. `engine/frame.calx` has the frame and the
  compressed-frame format as pure functions, and nothing in the engine knows the threshold.
- In lenient mode an unhandled packet is dropped and reported in `Output.problems`. Whether to
  go on or disconnect is the host's decision.

## For whoever owns docs/dev/CALX.md

Things that cost time here and are not obvious from the compiler's messages:

- A fallible function value (`fn(...) ! E`) cannot be stored or passed across modules. The step
  contract uses a type that implements an interface with a static `run` instead, registered
  through a generic method (`table.rewrite<MyHandler>(...)`).
- `impl Display for X { fn show(self) { print(...) } }` and `impl Equal for X { fn eq(self,
  other: Self) -> bool }`.
- There is no `assert_eq`: write `assert(a == b, "message")`. `assert(false, ...)` is refused:
  use `panic(...)`.
- A passing test shows nothing it printed. To look at a value while writing a test, `panic` with
  it.
- `String.push` takes a `rune`, not a `char`. To append one ASCII character from a table, use
  `push_str(TABLE[i..i + 1])`. Slicing a `str` through the middle of a rune panics.
- `+` does not join strings: interpolate (`"{a}{b}"`). Braces in a string literal are `\{` and
  `\}`.
- Shifts exist for `i32`, `i64`, `u32`, `u64` and `usize` only. Widen a `u8` or `u16` first.
- `a ?? b` next to another operator needs parentheses.
- A field and a method cannot share a name. A local or a parameter cannot have the name of a
  function in scope.
- `import a.{X}` brings `X` into scope and not `a`: `a.Y` is then unknown.
- An element cannot be moved out of a list. Read its fields in place or `.copy()` it.
- `mut x` cannot appear inside the argument of an `if` used as an expression. Do the call into
  a local first.
- `Shared(v)` makes a shared value, `s.value` reads it, `s.copy()` shares it.
- `embed()` fills fixed-size arrays only. To read a file of unknown size in a test, use
  `std.fs.read_text`, and remember the working directory is where `calx test` was run.
- `List` has no `resize` and no `index_of`.
- A test file in a folder needs `module a.b` matching its path under the package root.
- `std.io.read` and `std.io.write` are binary-safe on Windows, including bytes `0x0A`, `0x0D`
  and `0x1A`.
- `calx build tool.calx` puts `tool.exe` and `tool.pdb` beside the source.
- `calx check`, `calx test` and `calx build` worked from Git Bash here throughout. Only
  `calx run` is known to exit with 127 there.
