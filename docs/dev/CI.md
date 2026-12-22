# What GitHub runs

| Workflow | When | What |
|---|---|---|
| `ci.yml` | Every pull request and every push to `main` | Checks, formatting, unit tests on Linux and Windows, and the sweeps over every version ([TESTING](TESTING.md)) |
| `real-client.yml` | By hand | Mojang's own client ([REAL_CLIENTS](REAL_CLIENTS.md)) |
| `release-file.yml` | By hand | Builds the one file of a release and plays it on both systems ([BUILDING](BUILDING.md#a-release)) |

The account runs 40 jobs at once, all workflows and branches together. More than that wait in line. Look at what is
running (`gh run list`) before you start something large.

## The checks of a pull request

All jobs of `ci` start at the same time but the last:

| Job | What | On |
|---|---|---|
| Calx check | `calx check` and `fmt --check`, four files at a time (`.github/scripts/calx-ci.sh`) | Linux, Windows |
| Calx test | `calx test` for every file with tests, four at a time, on two machines with Linux and three with Windows | Linux, Windows |
| Plugin | `calx doctor` and the native plugin | Linux, Windows |
| Every packet on every version | The sweeps over blocks, slots, texts, tags, commands, entities, sounds and the slowest call, and the generated tables, nine programs at a time (`together.sh`) | Linux |
| Every item (1 to 3) | Every item to a third of the versions and back | Linux |
| Every item, the page | Puts the three thirds together, fails if a version is missing, and compares `docs/ITEMS.md` | Linux |
| Harness unit tests | The Node tests | Linux, Windows |

A new check goes where it fits, and into a job of its own when that job would take longer than the others. Take a program that uses one processor
into the list of `together.sh`. A new push to a pull request stops the run of the one before.

Which machine runs a test file follows from the file's name. To run one machine's share yourself: `calx-ci.sh test 1/3`; without a part it runs
them all. A test of the harness fails when `ci.yml` leaves a part out. If a test takes more than about ten seconds, name it in `slow` in that script.

To run a part of the item sweep yourself: `item-table.js <xlate> --part 1/3 --out part-1.json`, and `item-table.js --from <folder> --check` for the whole.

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
