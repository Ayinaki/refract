# Requests from tools/datagen

## For tools/supplement: version data minecraft-data lacks

Every release protocol has data. 485 (1.14.2), which minecraft-data lacks, has a supplement folder
that is a copy of 1.14.1's `protocol.json` (`tools/supplement/derive.mjs`; the generator checks
the copy against the original). These have data, but not their own, so any difference is invisible:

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
