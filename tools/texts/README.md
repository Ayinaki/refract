# texts

What each version of the game can read in a text, asked of the games themselves.

From 1.20.3 on a text is NBT, and a client that meets something in it that it doesn't know refuses the whole packet and
closes the connection. From 1.20.5 on that is so for the names in a hover too, such as the mob in a death message.
`engine/words/readable.calx` keeps such things from reaching a client. These files say what they are.

| File | What it is |
|---|---|
| `java/ReadTexts.java` | Runs inside a version's own jar and tells of each text it is given whether the game reads it: `ok`, or the game's own complaint. It starts no game. |
| `ask.mjs` | Sends the texts of `tests/harness/lib/text-cases.js` to thirteen versions, 1.20.4 to 26.4.1, and writes `refused.json`. |
| `refused.json` | For each text that some version refuses, the protocols that do. |

`tests/harness/lib/strict-text.js` is the same reader in JavaScript, which the bots use on every packet, and
`tests/harness/test/strict-text.test.js` holds it to `refused.json`.

## Asking again

```
node tools/texts/ask.mjs <jars> <libraries>
```

`<jars>` has `<version>.jar`, its `<version>.json` from Mojang's version manifest and, before 26.1, its `<version>.txt` of
mappings. `<libraries>` has the libraries' jars side by side. Neither is part of this repository: they are Mojang's. It
takes a minute, and with `SAY=1` it prints each complaint.

To ask a game about the texts that really reach it:

```
node tests/harness/bin/texts.js build/xlate --dump dumped
node tools/texts/ask.mjs <jars> <libraries> 767 dumped/767.txt
```

For a new version, add it to `VERSIONS` in `ask.mjs`, what it added to `text-cases.js`, and its rules to `strict-text.js`.
