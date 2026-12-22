# Texts older clients can't show: what is left

`engine/words` gives clients up to 1.21.4 a key they know or English
([ARCHITECTURE.md](../ARCHITECTURE.md#texts)). These are not done:

- **Clients on 1.21.5 to 26.3 (770 to 777).** Their texts pass `s777_778` untouched, so a key added after
  their version shows as it is. That step has to run `ctx.words` over every packet that holds a text, for
  these clients only: for older ones `s769_770` does it.
- **Commands.** Deaths, chat, disconnects, containers and items have their texts. The answers and errors of
  commands don't yet, and show the words of the key and its arguments, such as "Kill success single: Ann".
  Debug mode [lists them](../DEBUG.md#untranslated-texts).
- **Texts that become plain strings before 1.13**: names of entities, scoreboard and team texts show a translation key as it
  is. Items don't: `Words.letters` has every key of a name or lore written out in English for these clients.
- **Other parts of a component** a client doesn't know: `keybind` before 1.12, `object` before 1.21.9, click
  actions and tooltips added later.
