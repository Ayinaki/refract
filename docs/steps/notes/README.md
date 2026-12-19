# Step notes

One file per step, `sLLL_HHH.md`, written for the person who implements that step's translator
in both directions: down (newer server, older client) and up (older server, newer client). The
vocabulary and the version table are in [ARCHITECTURE.md](../../dev/ARCHITECTURE.md).

That person has these notes, the generated structural diff in `../diff/`, and nothing else. They
cannot ask the author anything, and a wrong statement here becomes a bug that is very hard to
find. So notes are exact, and they separate what is known from what is inferred.

## Method

1. **Establish the facts from data first.** Both sides of a step are in minecraft-data
   (`data/pc/<version>/`, where `protocol.json` is protodef; resolve a protocol to its folder
   through `data/dataPaths.json`, and where several game versions share a protocol use the newest
   that has the file) or in `data/supplement/pc/` in this repository. Write a small throwaway
   script (Node or Python, not committed) that diffs, per state and direction, the packet lists
   with their IDs and the packet structures with every type reference resolved, and that diffs
   the registry files: blocks and their states, items, entities, particles, sounds, effects,
   enchantments and the others present. Everything stated about names, IDs and layouts comes
   from this, not from memory.
2. **Then find what the data cannot show: behaviour.** Use the Minecraft Wiki's protocol
   documentation and its version history (the "Java Edition protocol" pages on minecraft.wiki,
   which absorbed wiki.vg, including their page histories and the protocol history pages),
   Mojang's release notes and the wiki's per-version changelogs. State facts in your own words
   and give the URL.
3. **Never** open ViaVersion, ViaBackwards, ViaRewind, ViaLegacy, ViaProxy or ProtocolSupport,
   not even to check an answer.

## Sections of each file, in this order

- **Summary**: five lines. How big the step is and what dominates it.
- **Handshake, status, login, configuration**: every change, or "none".
- **Packets added, removed, renamed, renumbered**: per state and direction, exact names on both
  sides and IDs.
- **Changed packet layouts**: for every packet whose layout changed, the fields before and after,
  field by field.
- **Shared type changes**: item stacks, entity metadata (the type IDs, and the per-entity index
  tables on both sides as far as they can be established), particles, chat component format, NBT
  form, position encoding, chunk section and light format, and any other type many packets use.
- **Behaviour the wire format does not show**: what a client of each side expects that the other
  side does not provide: acknowledgements, ordering, timing, things the client predicts, things
  the server must be told.
- **Content changes**: blocks, items, entities, particles, sounds, effects and other registry
  entries added, removed or renamed, with counts, and for each thing an older client lacks, a
  suggested fallback and why.
- **Down checklist**: concretely what a down translator must do to clientbound packets and to
  serverbound packets, and what it must remember per connection.
- **Up checklist**: the same for up.
- **Open questions**: everything that could not be established, said plainly. This section is
  valuable, not embarrassing.
- **Sources**.

Mark every statement that is not straight from the data: `(docs: URL)` or `(inferred)`.

A small step (a protocol bump with few changes) gets short notes, but still says exactly what
changed, including "nothing except X".

Before finishing, re-check a sample of the packet names, IDs and field lists against the data
files once more.
