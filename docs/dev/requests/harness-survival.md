# Requests from the survival suite

Faults that [the survival suite](../TESTING.md#survival-gameplay) finds and that need a change in the engine.
Each has an entry in `tests/harness/lib/survival/known.js`: take it out with the fix.

## For `s754_755`: the cursor after a click

`WindowClick` sends every click of 1.16.5 and older with no changed slots and an empty cursor, so that
the server sends back whatever differs. When the click really leaves the cursor empty, nothing
differs and nothing comes back. If the answer to an earlier click is still on its way, the client
then shows that stack on its cursor for good:

```
C>S window_click slot -999 button 1        the client's cursor: 16 to 15
C>S window_click slot 23   button 0        15 to empty
S>C set_slot -1/-1 15 birch_log            the answer to the first click; none follows
```

The server is right throughout. The click has to claim a cursor that is always wrong, or the step has to
send the cursor after each click itself. To check a fix, on every client from 47 to 754:

```sh
npm run survival -- --task <name> --clients 754 --stages fast-clicks --latency 200 --click-gap 200
```

## For `s047_107`: moves already on their way when a teleport comes

`Position` answers `teleport_confirm` to the server as the teleport passes through. The moves a 1.8 client
sent before it saw the teleport reach the server after that, so they count as moves from the new
place. Each is refused ("moved too quickly"), and each refusal is a new teleport that stops the player
and turns their view back. The bot answers a teleport with a `position_look` of exactly the place it was
given, as a 1.8 client should (check the jar): the confirmation belongs there, and moves before it should
not reach the server. Stage `teleport` with
`--latency 100` shows it. Once, just after a respawn, the server accepted such a move and the teleport was
undone.

## For `s758_759`: a dig the server refuses

Outside the world border the server keeps the block, and a client from 47 to 758 is left with a hole (stage
`refused`). [The step's notes](../../steps/notes/s758_759.md) explain why.

## For chat text: keys the client lacks

Stage `text`, read against each version's own `language.json`. The client shows such a key as it is.

| Clients | Keys |
|---|---|
| 47 to 316 | `chat.type.advancement.task`, `advancements.*` |
| 47 to 340 | `entity.minecraft.*`, in chat and in `combat_event` on the death screen |
| 47 to 578 | `chat.square_brackets` |

Only an advancement of type task and a death by a zombie were tried. Other new keys are likely
missing in the same way.

## For items: the name of a substitute

A substitute shows its own name: leaf litter is "Dead Bush" on 47 to 769 and a calcite slab "Diorite
Slab" on 770 to 777 (stage `substitute`). The suite expects the real item's name as a custom name.
