# Texts for older clients

A server sends most texts as a translation key, and the client looks the key up in its own language
file. A client that lacks the key shows the key: `entity.minecraft.zombie` in a death message on
1.12.2 and older. `engine/words` replaces such keys, and these scripts make its table.

| File | What it is |
|---|---|
| `engine/words/keys.txt`, `keys.calx` | GENERATED here. Which keys of the newest version each protocol knows. No texts. |
| `engine/words/texts.calx` | Written by hand: our own English for keys whose name says too little. |
| `engine/words/english.calx` | English for the rest, made from the registry ID in the key or, last, from the key's words. |
| `engine/words/component.calx` | Puts it into a text component. |
| `tools/words/rules.mjs` | Written by hand: the old names the scripts can't find by themselves. |

## Making the table

```sh
node tools/words/fetch.mjs ../refract-words           # English of every release, 67 files
node tools/words/keys.mjs ../refract-words            # writes engine/words/keys.txt and keys.calx
node tools/words/keys.mjs ../refract-words --report   # and prints every key some version lacks
```

**The language files are Mojang's. Keep them out of the repository**, and don't copy sentences from them
into `texts.calx`, whole or reworded: write what the key and its arguments mean. The table holds keys
and protocol numbers only.

Run it again when a new version is added: put the protocol in `protocols.mjs` first. The tests of
`engine/words` go through every line.

## The format of `keys.txt`

One key a line, sorted by byte, then the protocols that can show it:

```
entity.minecraft.zombie 47-340=entity.Zombie.name 393-
```

- `393-` : from 393 on the client has the key itself, and its text takes the same arguments.
- `47-340=entity.Zombie.name` : these have the same text under another key.
- `=other(21)` : the same, but `other` wants argument 2 first and then 1.
- A protocol in no range has nothing. The client gets English.

A key counts as known only if its text takes the same arguments as today's. A 1.8 client that gets fewer
arguments than its text wants shows an error instead of the text. Two releases that share a protocol
(1.8 and 1.8.9) count as knowing what both know, because the handshake doesn't tell them apart.

## How an old key is found

`keys.mjs` looks for a key with the same English text in the older file. An equal text isn't enough:
"Orange" is a colour and could be a fruit in another language. `FAMILIES` in `rules.mjs` says which
families of old keys may stand for a family of new ones.

Add a line to `RULES` when

- the old text is worded differently but means the same to a player (`tile.log.oak.name` for
  `block.minecraft.oak_log`), with the order of the arguments if it differs;
- the scripts find a key that means something else: give it `null`.

The script checks each rule: the old key must exist in every version the rule names and must not want an
argument the new one doesn't have.

## What the player loses

A text under an old key is in the player's own language. Everything else is English, whatever language
they play in.
