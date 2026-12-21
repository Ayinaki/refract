# Requests from the plugin's debug mode

[DEBUG.md](../DEBUG.md) describes what debug mode does today.

## For steps and tools/datagen: report block substitutions

Steps report the item stacks they replace (`note` in `engine/types/substitute.calx`, from the list in
`engine/mappings/names.calx`). Blocks are left:

- **Steps** should call `ctx.substituted(Registry.BlockState, source, shown)` for a block they replace.
  `source` is the ID on the side the packet comes from, `shown` the ID sent instead. Don't call it for
  every ID a step maps. With debug mode off it is one check.
- **Datagen** should list which block states a fallback rule maps, as `itemnames.calx` does for items.
  A table gives an ID and nothing about how it was chosen: a fallback and a rename look the same.
  Chunks need care: check each palette entry, not each block.

## For Calcite

Nothing here blocks debug mode, and none of it needs a new capability today.

- **Changing settings without a restart.** The host reads `config.toml` when it loads the plugin. A
  `/refract debug` command would need the `commands` capability, which Refract does not ask for. Reading the
  file again on a reload would be enough: Refract reads its settings anew for each connection.
- **A log file of its own.** The trace shares the server log, since writing files needs the `files`
  capability. Refract does not ask for it, so an operator has to copy the lines out.
