# Requests from the survival suite

Faults that [the survival suite](../TESTING.md#survival-gameplay) finds and that need a change in the engine.
Each has an entry in `tests/harness/lib/survival/known.js`: take it out with the fix.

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
