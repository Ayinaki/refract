#!/usr/bin/env bash
# Puts Calcite's plugin SDK (MIT, `plugins/sdk` of https://github.com/ellipog/calcite) at
# plugin/sdk, which calx.toml depends on. The SDK is generated code that Calcite owns, so it is not
# committed here: it is copied from the reference checkout when $REF has it at the pinned commit,
# and fetched from GitHub otherwise (as CI does). Run from anywhere; does nothing if plugin/sdk
# is already there.
set -euo pipefail

# The Calcite commit the plugin is built and tested against. Change it together with
# docs/dev/CALCITE_LIMITS.md, which was checked against the same commit.
COMMIT=29d55d1a981fd21ed89e74760bc043efc8eb60c3
REPO=https://github.com/ellipog/calcite.git

here="$(cd "$(dirname "$0")" && pwd)"
dest="$here/sdk"
if [ -f "$dest/calx.toml" ]; then
  exit 0
fi

if [ -n "${REF:-}" ] && [ -d "$REF/calcite/plugins/sdk" ] &&
   [ "$(git -C "$REF/calcite" rev-parse HEAD 2>/dev/null)" = "$COMMIT" ]; then
  cp -R "$REF/calcite/plugins/sdk" "$dest"
  echo "plugin/sdk: copied from \$REF/calcite at $COMMIT"
  exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git -C "$tmp" init -q
git -C "$tmp" remote add origin "$REPO"
git -C "$tmp" fetch -q --depth 1 --filter=blob:none origin "$COMMIT"
git -C "$tmp" sparse-checkout set plugins/sdk >/dev/null
git -C "$tmp" checkout -q FETCH_HEAD
cp -R "$tmp/plugins/sdk" "$dest"
echo "plugin/sdk: fetched from $REPO at $COMMIT"
