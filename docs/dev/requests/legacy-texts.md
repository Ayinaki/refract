# Texts older clients can't show: what is left

`engine/words` gives clients up to 1.21.4 a key they know or English
([ARCHITECTURE.md](../ARCHITECTURE.md#texts)). These are not done:

- **Clients on 1.21.5 to 26.3 (770 to 777).** Their texts pass `s777_778` untouched, so a key added after
  their version shows as it is. That step has to run `ctx.words` over every packet that holds a text, for
  these clients only: for older ones `s769_770` does it.
- **Sentences.** Keys without a text in `engine/words/texts.calx` show the words of the key and its arguments,
  such as "Kill success single: Ann". Debug mode [lists them](../DEBUG.md#untranslated-texts).
- **Texts that become plain strings before 1.13**: names of items and entities, lore, scoreboard and team texts.
  `plain` in `engine/steps/s340_393/items.calx` and `engine/steps/s047_107/inventory.calx` keep the key and
  drop the colours ([request](steps-legacy-items.md)).
- **Other parts of a component** a client doesn't know: `keybind` before 1.12, `object` before 1.21.9, click
  actions and tooltips added later.
- **A kick during login** is written by the plugin, not by a step, and isn't adapted.
