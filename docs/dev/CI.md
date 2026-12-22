# What GitHub runs

| Workflow | When | What |
|---|---|---|
| `ci.yml` | Every pull request and every push to `main` | Checks, formatting, unit tests on Linux and Windows, and the sweeps over every version ([TESTING](TESTING.md)) |
| `real-client.yml` | By hand | Mojang's own client ([REAL_CLIENTS](REAL_CLIENTS.md)) |
| `nightly.yml` | Every night at 01:23 UTC, and by hand | Mojang's own client in all 52 versions on what is on `main`, the code of 24 of them on [every value a server can send](TESTING.md#what-the-games-themselves-read), [online login](TESTING.md#online-login), and [a bot's whole session](TESTING.md#direct-plugin-sessions) on each version. A red one is somebody's to look at the next morning: a branch only plays what [its change reaches](REAL_CLIENTS.md#only-what-a-change-reaches) |
| `reads.yml` | By `nightly.yml` and `release-file.yml`, and by hand for a branch | The games' own code on [every value a server can send](TESTING.md#what-the-games-themselves-read) |
| `release-file.yml` | By hand | The round before a release: builds its one file and plays it in every way there is, on both systems ([below](#the-round-before-a-release)) |

The account runs 40 jobs at once, all workflows and branches together. More than that wait in line. Look at what is
running (`gh run list`) before you start something large.

## The checks of a pull request

All jobs of `ci` start at the same time but the last:

| Job | What | On |
|---|---|---|
| Calx check | `calx check` and `fmt --check`, four files at a time (`.github/scripts/calx-ci.sh`) | Linux, Windows |
| Calx test | `calx test` for every file with tests, four at a time, on two machines with Linux and three with Windows | Linux, Windows |
| Plugin | `calx doctor` and the native plugin | Linux, Windows |
| Every packet on every version | The sweeps over blocks, slots, texts, tags, statistics, commands, entities, sounds and the slowest call, and the generated tables, ten programs at a time (`together.sh`) | Linux |
| Every item (1 to 3) | Every item to a third of the versions and back | Linux |
| Every item, the page | Puts the three thirds together, fails if a version is missing, and compares `docs/ITEMS.md` | Linux |
| Harness unit tests | The Node tests | Linux, Windows |

A new check goes where it fits, and into a job of its own when that job would take longer than the others. Take a program that uses one processor
into the list of `together.sh`. A new push to a pull request stops the run of the one before.

Which machine runs a test file follows from the file's name. To run one machine's share yourself: `calx-ci.sh test 1/3`; without a part it runs
them all. A test of the harness fails when `ci.yml` leaves a part out. If a test takes more than about ten seconds, name it in `slow` in that script.

To run a part of the item sweep yourself: `item-table.js <xlate> --part 1/3 --out part-1.json`, and `item-table.js --from <folder> --check` for the whole.

## The round before a release

One run of `release-file.yml` ([BUILDING](BUILDING.md#a-release) has the command):

| Job | What | Machines |
|---|---|---|
| Windows library, refract.calcite | Both libraries at the same time, starting from what `ci` compiled on `main`. The second job packs the file once the first is done (`wait-for-artifact.sh`) | 2 |
| Drag and drop | A server nobody has set up, a restart, and an update from the version before, at the same time | 2 |
| Sessions 0 to 3 | A whole session of a bot on each of the 52 versions, four at a time | 8 |
| Reads | The code of the 24 games from 1.14.4 on reads every value a server can send (`reads.yml`, [TESTING](TESTING.md#what-the-games-themselves-read)), beside the rest from the start | 1 |
| Visits | Mojang's own client on each of the 52 versions ([REAL_CLIENTS](REAL_CLIENTS.md#all-52-before-a-release)) | 28, and the other 24 visits as soon as a machine is free |
| Online login | A session that is valid and one that isn't, on each of the 50 versions up to 26.3, and then what a player says where the server asks for signed chat, on the 48 below 26.2 ([TESTING](TESTING.md#online-login)). It is the job `Bots` of the visits, and runs without any visits too | 1 |

After the build that is all 40 machines there are. What waits in line makes the round longer, so tell the others first. For a round that leaves them room:
`-f visits=eras` plays 12 versions of Mojang's client instead of all, and `-f visits=none` none of them.

**The last whole round** is run 51062524840 of 22 December, on `e861a999` with #336 and #339, before #348 made the packs in smaller steps. It took 9 minutes and 40 seconds. All 104 sessions went through every stage,
drag and drop, restarts and the update from 0.2.0 passed on both systems, and 47 of 52 visits were whole. Red were Leaf Litter on 1.19, 1.19.2 and 1.19.3, and a call of 10.3 to 11.6 ms while the packs were made: in one
session (1.14.1 on Windows) and two visits, 1.21.5 and 26.4.1, which were whole the second time (run 51065905400). What had been fixed since 0.2.0 was right in Mojang's client on seven versions (run 51064534752), but for a disc
with a song of its own, which wasn't played. Online login passed on 1.8 to 26.3.

**Two visits on a machine** (`-f per_machine=2`) fit all 52 on 26 machines, in one go. That is off because it makes Refract's calls slower: in run 51054082592 three
visits of eight had a call of 10.2 to 11.6 ms while the packs were made, and Calcite takes a call over 10 ms of CPU time for a fault. It is the making of the packs alone, so turn it on when
that takes smaller steps.

**Four bots on a machine** (`-f at_once`) make such a call more frequent as well: 1 of 104 sessions had one with one bot at a time (run 51053771322), 2, 4
and 0 of 104 with four (runs 51053766867, 51057492203 and 51058637869). Those come some seconds after the player joined, while the packs are made. The session is red all the same, and stays so until
somebody has looked: `backend.log` says when it was, and a call over the limit during a login is another fault and keeps players out. Play the version again with `-f at_once=1`, which
takes 9 minutes for all of them and not 4. Each report says how long the slowest call took.

**What finds a slow login.** `slowest.js` in `ci` counts loop turns, so it finds one on every machine, every time. The round finds it when a machine is slow enough: with the
login of before #324 put back, run 51058637869 lost a 1.8.9 player in drag and drop on Windows (20.6 ms of 20), and all 104 sessions of the bots passed.

## Caches

GitHub keeps 10 GB for the repository. When that is full it throws out what was used longest ago. And **a run can only read what
its own branch or `main` has stored**, never another branch's. So `main` stores, and everything else reads:

| Cache | Size | Stored by |
|---|---|---|
| `calcite-linux-x64-<commit>-<calx>`: the server built at the commit in `plugin/get-sdk.sh` | 35 MB | The job `calcite` of `ci` on `main`, once for each commit. A branch that moves the commit builds its own until it is merged. `<calx>` is the compiler that server is built with, which `.github/scripts/get-calcite.sh` names: Calcite moves to a newer one more often than Refract does |
| `calcite-<system>-x64-<release>-<sum>`: a public release | 45 MB | The first run that asks for it. The sum is that of the release's `SHA256SUMS`, so a release made again under its old name is fetched again |
| `display-<machine>-<version>-<script>`: Ubuntu's packages for the hidden display Mojang's client runs on | 60 MB | The same job, or the first run on a new version of GitHub's machine. Without it each client fetches them, which mostly takes 10 seconds and has taken 12 minutes |
| `calx-<system>-<calx>`: the compiler | 90 to 140 MB | The first run after `CALX_RELEASE` in `ci.yml` has changed |
| `calx-build-<system>-<plugin, xlate or a part of the tests>-<calx>-<sources>`: what Calx compiled | up to 500 MB | `ci` on `main`, for each push that changes Calx code. Pull requests and `release-file.yml` start from the newest one |

After each push to `main` the job `tidy` runs `.github/scripts/tidy-caches.mjs`. It deletes all of Calx's builds but the
two newest of each system and kind, and every copy a branch keeps of something `main` has. To see what it would delete:

```sh
GITHUB_REPOSITORY=TrygveDev/refract node .github/scripts/tidy-caches.mjs --dry-run
```

Nothing of Mojang's goes in a cache: no game, no server, no texture.

In a workflow, take `.github/actions/calcite` for the server, which it puts at `calcite-bin/`, and `.github/actions/calx` for the compiler with its
builds. They know all of this.
