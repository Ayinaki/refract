# Requests from the legacy item work

## For the engine: a cheap check that diagnostics are on

`note` in `engine/types/substitute.calx` peeks at each stack to tell debug mode whether it becomes a
stand-in, also while debug mode is off. A `ctx.diagnosing()` that returns what `Ctx.substituted`
checks would let it return at once.
