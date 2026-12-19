# Roadmap

Status words are defined in [AGENT_GUIDE.md](AGENT_GUIDE.md): verified end to end, schema-checked,
unit-tested, written untested. Nothing is "supported" until it is verified end to end.

## Waves

### Wave A: foundation

| Task | Folder | Status |
|---|---|---|
| Engine core: wire, NBT, version, step contract, pipeline, session, `xlate` | `engine/`, `tools/xlate/` | unit-tested (#3). All 51 steps are stubs |
| Packet tables and structural step diffs | `tools/datagen/`, `engine/gen/`, `docs/steps/diff/` | unit-tested (#1). No data yet for 485, 776, 777, 778, 779 |
| Registry tables and mappings | `tools/datagen/`, `engine/mappings/` | in progress |
| Version data for 26.2 to 26.4.1 | `data/supplement/pc/` | in progress |
| Node harness: validator, bots, backend control | `tests/harness/` | in progress |
| Calcite upstream proposal and patches | `upstream/` | paused, partly written |
| Calx field guide | `docs/dev/CALX.md` | paused, partly written |
| Step notes, ten eras | `docs/steps/notes/` | paused, partly written |

### Wave B: shared machinery

| Task | Folder | Status |
|---|---|---|
| Text components across eras | `engine/text/` | not started |
| Item codecs across eras | `engine/types/` | not started |
| Chunk codecs across eras | `engine/types/` | not started |
| Entity metadata and particle codecs across eras | `engine/types/` | not started |
| Proxy: transport, login per era, encryption, forwarding | `proxy/` | not started |
| Plugin: 778 and 779 | `plugin/` | not started |
| Continuous integration | `.github/` | not started |

### Wave C: steps

One task per step, 51 in all. Down direction for every step, up direction from 777 on.

### Wave D: end to end

One task per client version family: join, chunks, movement, chat, blocks, inventory. Fix what
breaks. Then review, performance work and the first release.

## Work queue

At most three tasks run at a time. When one finishes, its result is checked and the next task in
this list starts. A task waits if what it depends on has not merged.

1. Node harness (running).
2. Registry tables and mappings (running).
3. Proxy: transport, login per era, encryption, forwarding. Unblocked now that the engine core
   has merged, and the longest task on the way to a first end-to-end test.
4. Step notes for 1.21.11 to 26.4.1.
5. Step `s778_779` and the plugin for 778 and 779. Needs the 26.x version data.
6. Re-run `tools/datagen` once `data/supplement/pc` has 26.2 to 26.4.1, then steps `s777_778`,
   `s776_777`, `s775_776`.
7. Continuous integration and the Calx field guide.
8. Step notes, newest era first, each era followed by its shared codecs and steps.
9. Calcite upstream proposal. It is written into `upstream/` only; sending anything to the
   Calcite project is the repository owner's decision.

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
| s578_735 | 1.15.2 to 1.16 | | |
| s735_736 | 1.16 to 1.16.1 | | |
| s736_751 | 1.16.1 to 1.16.2 | | |
| s751_753 | 1.16.2 to 1.16.3 | | |
| s753_754 | 1.16.3 to 1.16.5 | | |
| s754_755 | 1.16.5 to 1.17 | | |
| s755_756 | 1.17 to 1.17.1 | | |
| s756_757 | 1.17.1 to 1.18 | | |
| s757_758 | 1.18 to 1.18.2 | | |
| s758_759 | 1.18.2 to 1.19 | | |
| s759_760 | 1.19 to 1.19.2 | | |
| s760_761 | 1.19.2 to 1.19.3 | | |
| s761_762 | 1.19.3 to 1.19.4 | | |
| s762_763 | 1.19.4 to 1.20 | | |
| s763_764 | 1.20.1 to 1.20.2 | | |
| s764_765 | 1.20.2 to 1.20.4 | | |
| s765_766 | 1.20.4 to 1.20.6 | | |
| s766_767 | 1.20.6 to 1.21 | | |
| s767_768 | 1.21.1 to 1.21.3 | | |
| s768_769 | 1.21.3 to 1.21.4 | | |
| s769_770 | 1.21.4 to 1.21.5 | | |
| s770_771 | 1.21.5 to 1.21.6 | | |
| s771_772 | 1.21.6 to 1.21.8 | | |
| s772_773 | 1.21.8 to 1.21.10 | | |
| s773_774 | 1.21.10 to 1.21.11 | | |
| s774_775 | 1.21.11 to 26.1 | | |
| s775_776 | 26.1 to 26.2 | | |
| s776_777 | 26.2 to 26.3 | | |
| s777_778 | 26.3 to 26.4 | | |
| s778_779 | 26.4 to 26.4.1 | | |

## End-to-end matrix

Filled in by Wave D. One row per client version tested against Calcite 26.4.1 through the proxy.
