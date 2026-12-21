# Requests from the legacy item work

## For the text codecs: item names and lore on 1.12 and older

A component that reaches a 1.12 or older client as an item's name or lore loses its colours, and a
`translate` component shows as its raw key. A banner with
`item_name={translate:"block.minecraft.ominous_banner"}` is called `block.minecraft.ominous_banner` on
47, 107 and 340 (seen with raw clients on Calcite 26.4.1). 404 and 754 get the component itself, so
they show whatever their own language file has for the key.

The text comes from `plain` in `engine/steps/s340_393/items.calx`, which joins `text`, `translate`,
`with` and `extra`. Two callers are about items:

- `old_name` in the same file, for `display.Name`;
- `lore` in `engine/steps/s404_477/stacks.calx`, for each line of `display.Lore`.

What they need is one function from a JSON component to a legacy string, for instance
`legacy_text(json: String) -> String` in `engine/types/json_text.calx`: `§` codes for colour and style,
and keys resolved to English. `old_name` adds the `§r` for a name that isn't italic itself.

Going up, a legacy name with `§` codes becomes a plain text component. A creative client that moves a
stack with a coloured custom name therefore leaves the server with the colourless one. The inverse
function would fix that.

## For the block mappings: copper blocks shown as chests

`exposed_copper`, `weathered_copper`, `oxidized_copper`, their waxed forms and the chiseled ones are
shown as a **chest**, both the item and the placed block, on clients before 1.17 (`s754_755`). The
rule `fallback block copper | copper_chest -> chest | iron_block` is meant for copper chests, and also
catches `copper` once the word `exposed`, `weathered`, `oxidized` or `chiseled` is stripped. Plain
copper blocks become iron blocks, so these probably should too. The item follows the block rule,
so it needs no change of its own.

## For the engine: a cheap check that diagnostics are on

`note` in `engine/types/substitute.calx` peeks at each stack to tell debug mode whether it becomes a
stand-in, also while debug mode is off. A `ctx.diagnosing()` that returns what `Ctx.substituted`
checks would let it return at once.
