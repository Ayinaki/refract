# Texts older clients can't show: what is left

`engine/words` gives every client a key it knows or English, and takes out what its game can't read
([ARCHITECTURE.md](../ARCHITECTURE.md#texts)). These are not done:

- **Commands.** Deaths, chat, disconnects, containers and items have their texts. The answers and errors of
  commands don't yet, and show the words of the key and its arguments, such as "Kill success single: Ann".
  Debug mode [lists them](../DEBUG.md#untranslated-texts).
- **Texts that become plain strings before 1.13**: names of entities, scoreboard and team texts show a translation key as it
  is. Items don't: `Words.letters` has every key of a name or lore written out in English for these clients.
