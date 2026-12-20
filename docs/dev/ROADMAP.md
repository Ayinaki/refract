# Roadmap

Status words are defined in [AGENT_GUIDE.md](AGENT_GUIDE.md): verified end to end, schema-checked,
unit-tested, written untested. Nothing is "supported" until it is verified end to end.

## Waves

### Wave A: foundation

| Task | Folder | Status |
|---|---|---|
| Engine core: wire, NBT, version, step contract, pipeline, session, `xlate` | `engine/`, `tools/xlate/` | unit-tested (#3). All 51 steps are stubs |
| Packet tables and structural step diffs | `tools/datagen/`, `engine/gen/`, `docs/steps/diff/` | unit-tested (#1, #18). 485's data is a copy of 1.14.1's, `data/supplement/pc/1.14.2` |
| Registry tables and mappings | `tools/datagen/`, `engine/mappings/` | unit-tested (#9, #18). Every step to 26.4.1. Sounds for part of the steps only; no menu or block entity types |
| Version data for 26.2 to 26.4.1 | `data/supplement/pc/` | done (#13, #21). Checked against Mojang's reports and live captures. The 26.4 online-mode login flow has never been captured |
| Node harness: validator, bots, backend control | `tests/harness/` | unit-tested (#5). Run on Windows only. 776 to 779's schema data is the supplement's |
| Calcite upstream proposal and patches | `upstream/` | paused, partly written |
| Calx field guide | `docs/dev/CALX.md` | done (#15). Every quoted example compiles or fails as shown (`docs/dev/calx-examples/check.sh`) |
| Step notes, ten eras | `docs/steps/notes/` | 1.20.1 to 26.4.1 written (#14, #20, #23), untested; 1.18.2 to 1.20.1 in progress; the other six paused, partly written |

### Wave B: shared machinery

| Task | Folder | Status |
|---|---|---|
| Text components across eras | `engine/text/` | not started |
| Item codecs across eras | `engine/types/` | started with `s774_775` (#24): 1.21.11 and 26.1 forms, unit-tested |
| Chunk codecs across eras | `engine/types/` | started with `s774_775` (#24): 26.1 to 1.21.11 only |
| Entity metadata and particle codecs across eras | `engine/types/` | started with `s774_775` (#24) |
| Proxy: transport, login per era, encryption, forwarding | `proxy/` | unit-tested (#7, #18). A scripted 779 bot plays through it, through the engine. mineflayer clients of 1.21.4 to 26.1 play through it (End-to-end matrix). Logins for 47 to 763 written: real 1.14.4 to 1.20.1 clients get `success` and are in play while Calcite configures, offline and online, 1.19 and 1.19.2 also with a signed verify token; clients of 47 to 484 and 1.14.2 (485) get as far, with no step below 763 written yet (1.14.2 shown with the 1.14.1 client announcing 485). 776 and 777 log in, configure and play 10 s with scripted clients. Online mode runs against the harness's local session server, never against Mojang's |
| Plugin: 778 and 779 | `plugin/` | in progress |
| Continuous integration | `.github/` | done (#11). Calx checks and harness unit tests on Linux and Windows. Generators are not re-run against committed tables; no end-to-end run |

### Wave C: steps

One task per step, 51 in all. Down direction for every step, up direction from 777 on.

### Wave D: end to end

One task per client version family: join, chunks, movement, chat, blocks, inventory. Fix what
breaks. Then review, performance work and the first release.

## Work queue

At most four tasks run at a time. When one finishes, its result is checked and the next task in
this list starts. A task waits if what it depends on has not merged.

Running now: nothing. New work waits for Calcite's answer to the question in
`upstream/PROPOSAL.md`, part 1 (how a translator keeps state for a connection), which decides
how the plugin moves to Calcite's plugin API 1.3. The first pull request to Calcite is open
([ellipog/calcite#1296](https://github.com/ellipog/calcite/pull/1296)). The chain is whole from
26.4.1 down to 1.15.2, and every client version from 1.15.2 up passes the end-to-end session.

Next, in this order:

1. Calcite plugin API changes, sent to the Calcite project as pull requests. The repository owner
   has said such pull requests are fine. One dedicated task does this from the owner's fork and
   follows Calcite's own contribution rules; every other task keeps writing its needs into
   `docs/dev/requests/`. It starts from `docs/dev/requests/plugin-s778-779.md` (the protocol
   number in the session keys, which keeps 26.4 clients out of online mode) and the hooks listed
   in `docs/dev/CALCITE_LIMITS.md` that would let the plugin cover more than 26.4 and 26.4.1.
2. The end-to-end run's last check is racy: under load the harness stops Calcite before it has
   logged the bot leaving, and a client that passed all 18 stages is reported as failed with
   "the backend's log doesn't show the bot leaving" (Calcite then logs `Server closed`). Seen
   on 1.21.4, 1.21.3 and 1.20.1; each passes when run again. Make the harness wait for the line.
   A bot also lost its connection twice while exploring with nothing in the proxy's log
   (`docs/dev/requests/steps-s765_767.md`); find out whether that is load or the proxy.
3. The steps from `s736_751` down to `s404_477` (1.13.2 to 1.16.2), newest first. Their notes are
   merged.
4. Step notes for 1.8 to 1.13.2, which were never written, then those steps. The harness already
   shows open work in `s047_107` (16 of 69 recorded packets fail) and `s340_393` (9 of 80).
5. The up direction of `s777_778`, and the open points the 26.x steps list under "Not handled
   yet" in their notes (`docs/dev/requests/steps-s775_777.md`, `steps-s777_778.md`).
6. Online mode against a real Mojang account. The harness has a local session server
   (`login-probe --online`, `docs/dev/TESTING.md`), so the proxy's encryption and session check
   run with real clients; Mojang's own answer is still untested.
7. Supplement data the mappings still lack: menu types, block entity types, and the missing
   sound and enchantment lists (`docs/dev/requests/engine-mappings.md`).
   Closer fallbacks for new sounds (`docs/dev/requests/steps-s774_775.md`).

## Steps

| Step | Versions | Down | Up |
|---|---|---|---|
| s047_107 | 1.8 to 1.9 | | |
| s107_108 | 1.9 to 1.9.1 | | |
| s108_109 | 1.9.1 to 1.9.2 | | |
| s109_110 | 1.9.2 to 1.9.4 | | |
| s110_210 | 1.9.4 to 1.10 | | |
| s210_315 | 1.10 to 1.11 | | |
| s315_316 | 1.11 to 1.11.2 | | |
| s316_335 | 1.11.2 to 1.12 | | |
| s335_338 | 1.12 to 1.12.1 | | |
| s338_340 | 1.12.1 to 1.12.2 | | |
| s340_393 | 1.12.2 to 1.13 | | |
| s393_401 | 1.13 to 1.13.1 | | |
| s401_404 | 1.13.1 to 1.13.2 | | |
| s404_477 | 1.13.2 to 1.14 | | |
| s477_480 | 1.14 to 1.14.1 | | |
| s480_485 | 1.14.1 to 1.14.2 | | |
| s485_490 | 1.14.2 to 1.14.3 | | |
| s490_498 | 1.14.3 to 1.14.4 | | |
| s498_573 | 1.14.4 to 1.15 | | |
| s573_575 | 1.15 to 1.15.1 | | |
| s575_578 | 1.15.1 to 1.15.2 | | |
| s578_735 | 1.15.2 to 1.16 | verified end to end: mineflayer 1.15.2 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain (with the local harness patch `s754_755` needs). Schema-checked: a vanilla 1.16 capture translates with 49,665 of 49,665 play packets valid in 1.16 before and 49,674 of 49,674 in 1.15.2 after, every chunk, section, biome, stack and block state walked and paired by name with its source; a mineflayer 1.15.2 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16 passed the whole bot session and a trip to the Nether with a piglin, hoglin and strider. The codec's dimension types as 1.15.2's numbers (a type it lacks by its sky light and ceiling), a world change of the same number through another, spanning chunk longs and heightmaps, lightning as a weather entity, equipment one slot a packet, metadata indexes, new mobs as stand-ins, RGB text and hover contents, attribute keys, the UUID argument, smithing recipes and the smithing screen, custom statistics, menus, enchantments, biomes, block state, item, entity, particle and sound IDs; unit-tested packet by packet | written where the client sends something that changes: `use_entity` (sneaking, from `entity_action`), `abilities`, `update_jigsaw_block`, item IDs in stacks; unit-tested; the rest not written |
| s735_736 | 1.16 to 1.16.1 | verified end to end: mineflayer 1.16 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain (with the local harness patch `s754_755` needs). Schema-checked: a passthrough, as the two server jars differ in no class but `DetectedVersion` (every class compared) and their data reports are equal; a vanilla 1.16.1 capture translates with 57,961 of 57,961 play packets valid in 1.16, byte for byte unchanged; a mineflayer 1.16 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16.1 passed the bot session without the console stages | unit-tested: a passthrough |
| s736_751 | 1.16.1 to 1.16.2 | verified end to end: mineflayer 1.16.1 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain (with the local harness patch `s754_755` needs). Schema-checked: a vanilla 1.16.2 capture translates with 60,300 of 60,300 play packets valid in 1.16.1, every chunk, section, biome, stack and block state walked and paired by name with its source; a mineflayer 1.16.1 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16.2 passed the whole bot session and a trip to the Nether with piglins and a brute. The 1.16.2 codec, dimension and biomes as 1.16.1's, section updates as chunk ones, piglin metadata, the brute as a zombified piglin, block state, item, entity and sound IDs; unit-tested packet by packet | written where the client sends something that changes: the recipe book (`crafting_book_data` as `displayed_recipe` or four `recipe_book`), item IDs in stacks; unit-tested; the rest not written |
| s751_753 | 1.16.2 to 1.16.3 | schema-checked: a passthrough, as the two server jars differ in no network class (every class compared) and their data reports are equal; a vanilla 1.16.3 capture translates with 52,573 of 52,573 play packets valid in 1.16.2, byte for byte unchanged; a mineflayer 1.16.2 client through the proxy (patched locally to log into a 1.16 backend) on vanilla 1.16.3, and on vanilla 1.16.5 through `s753_754` too, passed the bot session without the console stages; against Calcite 26.4.1 through the whole chain, a mineflayer 1.16.2 client passed all 18 `refract-e2e` stages (with the local harness patch `s754_755` needs) | unit-tested: a passthrough |
| s753_754 | 1.16.3 to 1.16.5 | schema-checked: a vanilla 1.16.5 capture translates with 63,848 of 63,848 play packets valid in 1.16.3; `edit_book`'s hand becomes the inventory slot 1.16.5 reads (the selected hotbar slot, followed from `held_item_slot`, or 40); a mineflayer 1.16.3 client through the proxy (patched locally) on vanilla 1.16.5 passed the bot session without the console stages and edited books in hotbar slot 3 and the offhand, which without the step stay unedited; against Calcite 26.4.1 through the whole chain, a mineflayer 1.16.3 client passed all 18 `refract-e2e` stages (with the local harness patch `s754_755` needs) | unit-tested: `edit_book`'s slot becomes the hand; the rest passes |
| s754_755 | 1.16.5 to 1.17 | verified end to end: mineflayer 1.16.5 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain, as did 1.16.3 and 1.16.2; the bot's console commands were given the moved Y by a local harness patch (`docs/dev/requests/steps-s751_755.md`). Schema-checked: a vanilla 1.17 capture translates with 57,579 of 57,579 play packets valid in 1.16.5, and a vanilla 1.18 capture taken down the chain with 46,665 of 46,665; chunks, light, block entities, stacks and metadata walked, 0 errors. The world's lowest 256 blocks are shown from the client's y 0 (Calcite's -64 to 191), with every Y moved both ways; the split title, border, combat and destroy packets put back; `ping` through a `transaction`; the codec, chunks, light and heightmaps in 1.16.5's shape; metadata indices; sounds and custom stats from the registry reports; each click confirmed with a `transaction` (down only) | not written (only `settings`, `window_click`, `transaction`, the stacks and the Ys converted from the client) |
| s755_756 | 1.17 to 1.17.1 | verified end to end: mineflayer 1.17 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.17.1 capture translates with 51,370 of 51,374 play packets valid in 1.17 (the 4 are `sculk_vibration_signal`s the harness schema misreads; the vanilla 1.17 capture fails the same way); chunks, light, block entities and item stacks walked. State IDs dropped and filled back in per window, the cursor as `set_slot` -1 -1, one `destroy_entity` per entity, `edit_book` as pages and title (down only) | not written (only `window_click` and `edit_book` converted from the client) |
| s756_757 | 1.17.1 to 1.18 | verified end to end: mineflayer 1.17.1 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.18 capture (generated world) translates with 46,681 of 46,685 play packets valid in 1.17.1 (the 4 are `sculk_vibration_signal`s the harness schema misreads on both sides); chunks walked and compared block by block with the input (4,812,800 states, 211,968 biome cells, light, block entities), item stacks walked. The world keeps 1.18's height, Y -64 to 319 (the 1.17.1 client accepts it); chunks as `update_light` then `map_chunk` with a bit mask, a biome array and whole block entity compounds; the codec's biomes with `depth` and `scale`; `tile_entity_data` actions; the renamed block tag; items, particles and sounds (down only) | written where the client sends something that changes: `settings` (server listing flag), item IDs in `set_creative_slot` and `window_click`; the rest not written |
| s757_758 | 1.18 to 1.18.2 | verified end to end: mineflayer 1.18.1 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.18.2 capture translates with 35,277 of 35,280 play packets valid in 1.18.1 (the other 3 are block-destination `sculk_vibration_signal`s the harness schema misreads on both sides), and a vanilla 1.21.8 capture down the whole chain gives 37,163 of 37,163; chunks, block entities and item stacks walked. Effect IDs as bytes, `infiniburn` without `#`, tags of 1.18.1's five registries (down only) | not written (the client sends nothing that changes) |
| s758_759 | 1.18.2 to 1.19 | verified end to end: mineflayer 1.18.2 passed all 18 `refract-e2e` stages against Calcite 26.4.1 through the whole chain. Schema-checked: a vanilla 1.19 capture gives 39,414 of 39,414 play packets valid in 1.18.2, a vanilla 1.21.8 capture down the whole chain 37,163 of 37,163; chunks, block entities and item stacks walked. 1.19's codec, chat as 1.18.2 `chat` (unsigned, as D11), mob spawns, paintings, metadata, particles, sounds, effects, trades, tags (down only) | written where the client sends something that changes: chat as unsigned `chat_message` or `chat_command`, block sequences, beacon effects, item IDs, login start; the rest not written |
| s759_760 | 1.19 to 1.19.2 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.19.2 capture translates with 49,045 of 49,051 play packets valid in 1.19 (the 6 are metadata serializers minecraft-data 1.19 lacks; the vanilla 1.19 capture fails the same way), and a 1.19.3 capture through `s760_761` and this step with 44,966 of 44,968; a mineflayer 1.19 client through the proxy on vanilla 1.19.2, and on vanilla 1.19.3 through both steps (proxy patched to log into those backends), passed the bot session with console chat, not yet Calcite (`s761_762` and `s765_766` are stubs). Chat crosses unsigned, 1.19's chat types in the codec | not written (only chat converted from the client) |
| s760_761 | 1.19.2 to 1.19.3 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.19.3 capture translates with 44,968 of 44,968 play packets valid in 1.19.2 (and its login), chunks read by the dimension's section count (1.19.3 pads them), every registry ID walked; a mineflayer 1.19.2 client through the proxy on vanilla 1.19.3 (proxy patched to log into a 1.19.3 backend) passed the bot session with console chat, not yet Calcite (`s761_762` and `s765_766` are stubs). Chat crosses unsigned, `enforcesSecureChat` false | not written (only chat, `set_creative_slot` and `window_click` converted from the client) |
| s761_762 | 1.19.3 to 1.19.4 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.19.4 capture (with `update_1_20`) translates with 44,946 of 44,946 packets valid in 1.19.3, and a 1.20.1 capture through `s762_763` and this step with 54,455 of 54,455; chunks by section count, every registry ID walked; a mineflayer 1.19.3 client through the proxy on vanilla 1.20.2 (with `s763_764` and `s762_763`) passed the bot session, not yet Calcite (`s765_766` is a stub). Damage events as hurt statuses, biome codec in 1.19.3's form, display entities not spawned, the template smithing table closed | not written (only `set_creative_slot` and `window_click` converted from the client) |
| s762_763 | 1.19.4 to 1.20 | verified end to end in the chains of the clients at and below this step (End-to-end matrix): the whole session against Calcite 26.4.1. Schema-checked: a vanilla 1.20.1 capture translates with 55,482 of 55,482 packets valid in 1.19.4, chunks read by the dimension's section count (1.20.1 pads them); a mineflayer 1.19.4 client through the proxy on vanilla 1.20.2 (with `s763_764`) passed the bot session, not yet Calcite (`s765_766` is a stub). Signs and pots in the old form, `update_1_20` flag added | not written (only `update_sign`, `set_creative_slot` and `window_click` converted from the client) |
| s763_764 | 1.20.1 to 1.20.2 | verified end to end in the chains of 1.20.1 and older clients (End-to-end matrix): the whole session against Calcite 26.4.1. Before that, against vanilla servers: a mineflayer 1.20.1 client through the proxy on vanilla 1.20.2, and on vanilla 1.20.4 through `s764_765` too, passed the bot session without the stages that need Calcite's console. Configuration folded into play. Schema-checked: a 1.20.2 capture translates with 34,013 of 34,013 play packets valid in 1.20.1, and a 1.20.4 capture through both steps with 25,977 of 25,977 (down only) | not written |
| s764_765 | 1.20.2 to 1.20.4 | verified end to end against vanilla 1.20.4 (a mineflayer 1.20.2 client through the proxy, the bot session without the console stages), and since then against Calcite 26.4.1 in the chains of 1.20.2 and older clients (End-to-end matrix); schema-checked: a 1.20.4 capture translates with its login, 6 configuration and 25,986 of 25,986 play packets valid in 1.20.2 (down only) | not written |
| s765_766 | 1.20.4 to 1.20.6 | verified end to end in the chains of 1.20.4, 1.20.2, 1.20.1 and 1.19.4 clients (End-to-end matrix): the whole session, on the first run. Schema-checked: a 1.20.6 capture translates with 36,597 of 36,597 play packets valid in 1.20.4 (36,046 of 36,598 before), and a 1.21.11 capture down the whole chain with 39,841 of 39,841. Item stacks from data components to 1.20.4's NBT; block entity NBT (banners, heads, stacks) in 1.20.4's form; every item ID, block state and block entity type below 1.20.4's counts; chunks walked block by block (down only) | not written (only `chat_command`, `set_creative_slot` and `window_click` converted from the client) |
| s766_767 | 1.20.6 to 1.21 | verified end to end in a 1.20.6 client's chain: the whole session. Schema-checked: a 1.21.1 capture translates with 38,272 of 38,293 play packets valid in 1.20.6 (38,203 before), and a 1.21.11 capture down the whole chain with 39,833 of 39,849; the others are potions, instruments, food, wolf variants and recipes that minecraft-data 1.20.5 misdescribes, as in a 1.20.6 capture. Every item ID, block state and block entity type below 1.20.6's counts; chunks walked block by block (down only) | not written |
| s767_768 | 1.21.1 to 1.21.3 | verified end to end in a 1.21.1 client's chain: the whole session, once `s769_770` converted text components (before that it failed at the sign there). Schema-checked: a 1.21.3 capture translates with 36,358 of 36,372 play packets valid in 1.21.1, and a 1.21.11 capture down the whole chain with 39,837 of 39,849 (the others are potions, instruments and food that minecraft-data 1.21.1 misdescribes). Chunks walked block by block (down only) | not written |
| s768_769 | 1.21.3 to 1.21.4 | verified end to end in the chains of 1.21.1 and 1.21.3 clients: the whole session, once `s769_770` converted text components (before that they failed at the sign there); schema-checked: a 1.21.4 capture translates with 40,081 of 40,085 play packets valid in 1.21.3 (the other 4 are explosions minecraft-data 1.21.3 misdescribes), every entity type and sound naming the same entry and every item the same or its fallback, chunks walked block by block, and registries equal to the 1.21.3 data pack's (down only) | not written |
| s769_770 | 1.21.4 to 1.21.5 | verified end to end in a 1.21.4 client's chain (End-to-end matrix); schema-checked: a 1.21.5 capture translates with 45,714 of 45,714 play packets valid in 1.21.4, every item, block state, entity type, attribute and sound naming the same entry or the mapping data's fallback, and configuration equal to a 1.21.4 server's apart from new tags; 1.21.8, 1.21.10 and 1.21.11 captures down the whole chain validate in 1.21.4 with every chunk walked whole (down only) | not written |
| s770_771 | 1.21.5 to 1.21.6 | verified end to end in the chains of 1.21.4 and 1.21.5 clients (End-to-end matrix); schema-checked: a 1.21.6 capture translates with 42,923 of 42,923 play packets valid in 1.21.5, every item, block state, entity type, attribute and sound naming the same entry or the mapping data's fallback, and configuration equal to a 1.21.5 server's apart from new tags (down only) | not written |
| s771_772 | 1.21.6 to 1.21.8 | verified end to end in the chains of 1.21.4 to 1.21.6 clients (End-to-end matrix); schema-checked: a 1.21.8 capture translates with 38,350 of 38,350 play packets valid in 1.21.6, every item and sound naming the same entry, and configuration equal to a 1.21.6 server's (down only) | not written |
| s772_773 | 1.21.8 to 1.21.10 | verified end to end in the chains of 1.21.4 to 1.21.8 clients (End-to-end matrix), but Calcite sends no code of conduct, so that path is not; schema-checked: a 1.21.10 capture translates with 35,228 of 35,228 play packets valid in 1.21.8 (25,320 before), every block state in its chunks naming the same block, and the code of conduct accepted for the client (down only) | not written |
| s773_774 | 1.21.10 to 1.21.11 | verified end to end in the chains of 1.21.4 to 1.21.10 clients (End-to-end matrix); schema-checked: a 1.21.11 capture translates with 39,863 of 39,863 play packets valid in 1.21.10, and its biomes and dimension types come out as the 1.21.10 server sends them | not written |
| s774_775 | 1.21.11 to 26.1 | verified end to end in the chains of 1.21.4 to 1.21.11 clients (End-to-end matrix); schema-checked (#24): a 26.1 capture translates with 42,880 of 42,880 play packets valid | not needed |
| s775_776 | 26.1 to 26.2 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix); schema-checked: a 26.2 capture translates with 49,457 of 49,468 play packets valid (the other 11 fail minecraft-data 26.1 in vanilla 26.1 bytes too) | not needed |
| s776_777 | 26.2 to 26.3 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix), after folding the client's move after a teleport accept into the accept; schema-checked: a 26.3 capture translates with all 47,722 play packets valid in 26.2 (down only) | not needed |
| s777_778 | 26.3 to 26.4 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix); schema-checked: a 26.4 capture translates with 42,625 of 42,625 play packets valid | not written |
| s778_779 | 26.4 to 26.4.1 | verified end to end in the chains of 1.21.4 to 26.1 clients (End-to-end matrix); schema-checked (#26): play serverbound 336 of 336 valid; Calcite's own bot, patched to 778, joins Calcite 26.4.1 through the plugin | schema-checked (#26): play serverbound 341 of 341 valid |

## End-to-end matrix

Filled in by Wave D. One row per client version tested against Calcite 26.4.1 through the proxy.
`npm run e2e:refract` in `tests/harness` runs every row (`docs/dev/TESTING.md`, "refract-e2e").

The session, in order: offline login through the proxy (Velocity forwarding to Calcite, creative,
flat world, peaceful); configuration with the core pack; spawn; the chunks around spawn loaded
and the block under the bot known; a walk of 3 blocks east that the server keeps; a chat message
that comes back; a grass block broken and a dirt block placed from a creative slot, each seen as
a block update; a window click moving the dirt from the hotbar into the inventory and staying
there; a cow, a sheep, an armor stand and a dropped stack of 3 diamonds summoned from Calcite's
console, each seen as an entity of its type and the item as 3 diamond; a chest set from the
console with 5 emeralds in it, opened as a 27-slot window showing them, and closed; rain and the
time set from the console, both seen; an oak sign with two lines set from the console, its text
read from its block entity data; the bot's own entry in the tab list, and a change to survival
seen there and in the bot's game mode; 10 damage from the console, seen as lost health and a hurt;
a kill from the console, the death seen, the respawn asked for and the bot back alive on loaded
ground, then back in creative; a trip to the End and back with `calcite dimension`, each a
respawn into the right dimension with the ground under the bot loaded (the obsidian platform,
then spawn); a sprint of 40 blocks north into new chunks, with the
server moving the view and the ground under the bot loaded at the end; 20 s idle with a
keep-alive answered; leaving, which Calcite logs as `lost connection:
Disconnected`. Throughout: no packet the bot fails to parse, no engine problem in the proxy's log,
and every packet between the proxy and Calcite parsing as 26.4.1's, both ways (about 1,090
serverbound and 1,750 to 2,400 clientbound per run, of 53 to 55 clientbound and 19 serverbound play
packet types).

| Client | Protocol | Chain | Status | Client library |
|---|---|---|---|---|
| 26.1 (26.1.2) | 775 | `s775_776` to `s778_779` | verified end to end: the whole session above | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.11 | 774 | `s774_775` to `s778_779` | verified end to end: the whole session above | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.10 | 773 | `s773_774` to `s778_779` | verified end to end: the whole session above, with no change to any step | mineflayer 4.39.1 as 1.21.10 (minecraft-data's 1.21.9 data, which 1.21.10 shares), minecraft-protocol 1.68.0 |
| 1.21.8 | 772 | `s772_773` to `s778_779` | verified end to end: the whole session above, with no change to any step | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.6 | 771 | `s771_772` to `s778_779` | verified end to end: the whole session above, with no change to any step | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.5 | 770 | `s770_771` to `s778_779` | verified end to end: the whole session above, with no change to any step | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.4 | 769 | `s769_770` to `s778_779` | verified end to end: the whole session above, after `s769_770` converted text components (the first run failed at the sign) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.3 | 768 | `s768_769` to `s778_779` | verified end to end: the whole session above | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.21.1 | 767 | `s767_768` to `s778_779` | verified end to end: the whole session above | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.20.6 | 766 | `s766_767` to `s778_779` | verified end to end: the whole session above | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.20.4 | 765 | `s765_766` to `s778_779` | verified end to end: the whole session above, on the first run | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.20.2 | 764 | `s764_765` to `s778_779` | verified end to end: the whole session above, on the first run through `s765_766` | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.20.1 | 763 | `s763_764` to `s778_779` | verified end to end: the whole session above, on the first run through `s765_766`; the proxy logs it in and holds it in play while Calcite configures | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.19.4 | 762 | `s762_763` to `s778_779` | verified end to end: the whole session above, on the first run through `s765_766`; logged in as 1.20.1 is | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.19.3 | 761 | `s761_762` to `s778_779` | verified end to end: the whole session above, on the first run against Calcite | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.19.2 | 760 | `s760_761` to `s778_779` | verified end to end: the whole session above, on the first run against Calcite; chat is unsigned both ways (`docs/steps/notes/s759_760.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.19 | 759 | `s759_760` to `s778_779` | verified end to end: the whole session above, on the first run against Calcite; chat is unsigned both ways | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.18.2 | 758 | `s758_759` to `s778_779` | verified end to end: the whole session above | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.18.1 (and 1.18) | 757 | `s757_758` to `s778_779` | verified end to end: the whole session above; the harness names protocol 757 by 1.18.1 | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.17.1 | 756 | `s756_757` to `s778_779` | verified end to end: the whole session above, on the first run against Calcite; the world keeps 1.18's height, Y -64 to 319 (`docs/steps/notes/s756_757.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.17 | 755 | `s755_756` to `s778_779` | verified end to end: the whole session above, on the first run against Calcite; mineflayer doesn't list 1.17 as tested, minecraft-data has its data | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.16.5 | 754 | `s754_755` to `s778_779` | verified end to end: the whole session above; the client sees the lowest 256 blocks of a dimension, Calcite's Y -64 to 191 shown as 0 to 255 (`docs/steps/notes/s754_755.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.16.3 | 753 | `s753_754` to `s778_779` | verified end to end: the whole session above; the client sees the lowest 256 blocks of a dimension, Calcite's Y -64 to 191 shown as 0 to 255 (`docs/steps/notes/s754_755.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.16.2 | 751 | `s751_753` to `s778_779` | verified end to end: the whole session above; the client sees the lowest 256 blocks of a dimension, Calcite's Y -64 to 191 shown as 0 to 255 (`docs/steps/notes/s754_755.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.16.1 | 736 | `s736_751` to `s778_779` | verified end to end: the whole session above; the client sees the lowest 256 blocks of a dimension, Calcite's Y -64 to 191 shown as 0 to 255 (`docs/steps/notes/s754_755.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.16 | 735 | `s735_736` to `s778_779` | verified end to end: the whole session above; the client sees the lowest 256 blocks of a dimension, Calcite's Y -64 to 191 shown as 0 to 255 (`docs/steps/notes/s754_755.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |
| 1.15.2 | 578 | `s578_735` to `s778_779` | verified end to end: the whole session above; the same 256 blocks as the 1.16 clients; piglins, hoglins and striders show as stand-ins (`docs/steps/notes/s578_735.md`) | mineflayer 4.39.1, minecraft-protocol 1.68.0 |

The 1.21.5 to 1.21.10 rows passed on their first run, with the steps as merged, and again once the
session took in the sign, tab list, damage, death and dimension stages. What their steps
handle but the session never caused, so is not verified: the code of conduct (`s772_773` accepts
it for the client; Calcite sends none), debug subscriptions, the two configuration packets
minecraft-data lists as serverbound up to 1.21.5 (`custom_report_details`, `server_links`;
Calcite sends neither), and item hashes in window clicks for items with converted components
(the click moves plain dirt, whose hash can't differ, and the server re-sends nothing after it).
Calcite logs `Mismatch in destroy block pos` once per run for every client, 1.21.11 and 26.1 too:
mineflayer in creative sends a finished dig after the start that already broke the block.

The 1.21.4 row failed its first run at the sign: 1.21.5 changed how text components are written
(click and hover events, and text stored in NBT), which the first version of `s769_770` missed.
With the conversion it passed every stage, and the six rows above passed again in the same run.
Of the text carriers, the session causes chat and system messages with click and hover events,
a sign, the tab list and death messages; the rest (titles, boss bars beyond the dragon's,
scoreboards, books, named items, maps, server links) are unit-tested only.

Not covered by the session, so not verified for any client: mobs that fight and combat with
them, other container types (furnaces, crafting, villagers), the Nether, walking through a
portal, signs being edited, books, boss bars beyond the End's dragon bar, scoreboards, the tab
list's header, footer and display names, other players, online mode and everything a
person sees but mineflayer doesn't check (rendering, sounds, particles). The session runs on
Windows only; CI doesn't run it.
