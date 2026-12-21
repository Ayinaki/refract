# Requests from the plugin's debug mode

[DEBUG.md](../DEBUG.md) describes what debug mode does today.

## For steps and tools/datagen: report substitutions

The engine counts substitutions per registry and lists the distinct pairs, but no step reports any
yet, so the summary never has them.

- **Steps** that pick a substitute by hand should call it where they pick:

  ```calx
  ctx.substituted(Registry.Item, source, shown)
  ```

  `source` is the ID on the side the packet comes from, `shown` the ID sent instead. Don't call it for
  every ID a step maps. With debug mode off it is one check.
- **Datagen** should mark which entries of a mapping table are fallbacks, so the steps can ask.
  At runtime a table gives an ID and nothing about how it was chosen: a fallback and a rename look the
  same. A sorted list of fallback source IDs per table and direction, behind something like
  `IdMap.is_fallback(id)`, would do. The generated reports already know them. Chunks need care:
  check each palette entry, not each block.

## For the owner of TESTING.md

Please add this where the plugin's checks are described:

> To see what Refract did to a connection, turn on debug mode: [DEBUG.md](DEBUG.md) explains the output
> and how to turn a glitch from a real client into a report, and `node plugin/debug-check.mjs --task <name>` checks
> debug mode end to end.

## For the harness: plugin configuration

`startCalcite` has no option for a plugin's `config.toml`. `plugin/debug-check.mjs` writes
`plugins/refract/config.toml` into the server's folder before starting it. A `pluginConfig` option would let any
scenario run with the trace on.

## For Calcite

Nothing here blocks debug mode, and none of it needs a new capability today.

- **Changing settings without a restart.** The host reads `config.toml` when it loads the plugin. A
  `/refract debug` command would need the `commands` capability, which Refract does not ask for. Reading the
  file again on a reload would be enough: Refract reads its settings anew for each connection.
- **A log file of its own.** The trace shares the server log, since writing files needs the `files`
  capability. Refract does not ask for it, so an operator has to copy the lines out.
