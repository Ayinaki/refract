# Requests from tools/datagen

## For tools/supplement: version data minecraft-data lacks

The generator skips these protocols, so their packet tables are empty and the steps next to them
have no diff (`s480_485`, `s485_490`, `s775_776` to `s778_779`):

| Protocol | Game version | Why |
|---|---|---|
| 485 | 1.14.2 | minecraft-data has no `protocol.json` for any version of this protocol. |
| 776 | 26.2 | Not in minecraft-data. |
| 777 | 26.3 | Not in minecraft-data. |
| 778 | 26.4 | Not in minecraft-data. |
| 779 | 26.4.1 | Not in minecraft-data. |

These have data, but not their own, so any difference is invisible:

| Protocol | Game version | Data used |
|---|---|---|
| 108 | 1.9.1 | `pc/1.9.1-pre2`, a pre-release with the same protocol number. |
| 316 | 1.11.2 | `pc/1.11`, shared with 315; its `version.json` says 315. |
| 753 | 1.16.3 | `pc/1.16.2`, shared with 751 and 754; its `version.json` says 751. |
| 754 | 1.16.5 | `pc/1.16.2`, as above. |

Put a folder per game version under `data/supplement/pc/<version>/` with `protocol.json` and
`version.json` in minecraft-data's format, and add the versions to
`data/supplement/pc/common/protocolVersions.json` if minecraft-data's list lacks them. Then run
`tools/datagen` (see its README) and commit the result.

## For the roadmap owner

`docs/dev/ROADMAP.md` still lists "Packet tables and structural step diffs" as not started.
