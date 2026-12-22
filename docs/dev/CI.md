# What GitHub runs

| Workflow | When | What |
|---|---|---|
| `ci.yml` | Every pull request and every push to `main` | Checks, formatting, unit tests on Linux and Windows, and the sweeps over every version ([TESTING](TESTING.md)) |
| `real-client.yml` | By hand | Mojang's own client ([REAL_CLIENTS](REAL_CLIENTS.md)) |
| `release-file.yml` | By hand | Builds the one file of a release and plays it on both systems ([BUILDING](BUILDING.md#a-release)) |

The account runs 40 jobs at once, all workflows and branches together. More than that wait in line. Look at what is
running (`gh run list`) before you start something large.

## Caches

GitHub keeps 10 GB for the repository. When that is full it throws out what was used longest ago. And **a run can only read what
its own branch or `main` has stored**, never another branch's. So `main` stores, and everything else reads:

| Cache | Size | Stored by |
|---|---|---|
| `calcite-linux-x64-<commit>-<calx>`: the server built at the commit in `plugin/get-sdk.sh` | 35 MB | The job `calcite` of `ci` on `main`, once for each commit. A branch that moves the commit builds its own until it is merged |
| `calcite-<system>-x64-<release>-<sum>`: a public release | 45 MB | The first run that asks for it. The sum is that of the release's `SHA256SUMS`, so a release made again under its old name is fetched again |
| `calx-<system>-<calx>`: the compiler | 90 to 140 MB | The first run after `CALX_RELEASE` in `ci.yml` has changed |
| `calx-build-<system>-<calx>-<sources>`: what Calx compiled | 400 to 750 MB | `ci` on `main`, for each push that changes Calx code. Pull requests start from the newest one |

After each push to `main` the job `tidy` runs `.github/scripts/tidy-caches.mjs`. It deletes all of Calx's builds but the
two newest of each system, and every copy a branch keeps of something `main` has. To see what it would delete:

```sh
GITHUB_REPOSITORY=TrygveDev/refract node .github/scripts/tidy-caches.mjs --dry-run
```

Nothing of Mojang's goes in a cache: no game, no server, no texture.

To use Calcite in a workflow, take `.github/actions/calcite`. It puts the server at `calcite-bin/` and knows all of this.
