![Refract 0.2.1 for Calcite 26.4.1](https://raw.githubusercontent.com/TrygveDev/refract/v0.2.1/assets/brand/release.png)

0.2.0 with five faults fixed, and nothing else changed.

**If players join you on 1.20.3 or 1.20.4, please update.** Every explosion near them threw them out of the server, and so did every vibration on its way to a sculk sensor.

### Fixed

- **1.20.3 and 1.20.4**: TNT, a creeper, a wind charge or any other explosion nearby threw the player out. So did a vibration on its way to a sculk sensor. They stay in the game now.
- **26.3 and older**: a bee nest or hive with bees in it couldn't be seen as an item, not on the ground and not in the inventory. Whoever joined again with one saw an empty inventory, and a chest with one in it looked empty too. The server had everything all along, and now the player sees it.
- **1.20.5 to 26.3**: a few rare items threw a player out as soon as they were in sight: a debug stick that was used on a newer block, a locked item or container whose key is a newer item (up to 1.21.1 any lock), and up to 1.21.4 a disc that a plugin gave a song of its own.
- **1.16.5 and older**: a map stayed blank when there was newer ground on it, such as deepslate. It is drawn now, in the nearest colors that game has.
- **1.8**: a boss bar, which is a line above the hotbar there, went away after three seconds when nothing about it changed. It stays for as long as the server shows it.

[Every change since 0.2.0](https://github.com/TrygveDev/refract/compare/v0.2.0...v0.2.1)

### Update

Stop the server, replace `refract.calcite` in `plugins/` with the one below, and start it again. Keep only one copy. The log says `Loaded plugin refract 0.2.1`. Your world and your settings stay as they are, and there is nothing new to set.

It needs the same Calcite as 0.2.0: **the nightly build of 22 December 2026 or a newer one**, on a processor with AVX2. Do you still run 0.1.0, or is this your first Refract? Then read [the notes of 0.2.0](https://github.com/TrygveDev/refract/releases/tag/v0.2.0) as well.

### What doesn't work yet

The same as in 0.2.0:

- After a `restart` players on older versions have to join again.
- 1.16.5 and older see 256 of the world's 384 blocks of height.
- Many newer blocks, and all newer mobs, are still shown as the closest old one.
- On a server with a resource pack of its own, players on 1.20.2 and older get yours alone.
- With Velocity, 1.8 to 1.12.2 can't join, and the textures need one setting.
- On a slow connection a stack can jump back for a moment while a player on 1.16.5 or older clicks quickly. From 1.21.5 on this happens with items shown as another one.
- On a very busy machine Calcite can stop a call of Refract's that takes too long, and one player then loses the connection. They can join again.
- On 1.19 to 1.19.3 a click goes through Leaf Litter to the ground below. Dig that, and the leaves go with it.
- On a slow server the first start may log a line or two about a time budget while the packs are made. It tries again by itself, up to three times. If the log then says `No newer textures`, start the server once more.

[The whole list](https://github.com/TrygveDev/refract/blob/v0.2.1/plugin/README.md#what-doesnt-work-yet) · [What each version was tested with](https://github.com/TrygveDev/refract/blob/main/docs/COMPATIBILITY.md) · [Report a problem](https://github.com/TrygveDev/refract/issues)
