#!/usr/bin/env bash
# The Calx checks CI runs, from the repository's root: calx-ci.sh check | fmt | test
#
# Every tracked .calx file under engine/, proxy/, tools/ and plugin/ is covered, so a new package is
# picked up without a change here. plugin/ builds on Calcite's plugin SDK, which is not committed:
# plugin/get-sdk.sh fetches it first, at the Calcite commit it pins. Each mode goes on after a failure and lists everything that failed,
# so one run shows all the damage, and exits 1 if there was any.
#
# `check` also builds the engine as Calcite builds a plugin: `--safe-only`, no `unsafe` and no
# `extern` anywhere (Calcite forces `allow_unsafe_modules = ["calcite.abi"]` on a source plugin,
# docs/dev/CALCITE_LIMITS.md), and the plugin's entry the same way, with only the SDK's
# `calcite.abi` blessed by its calx.toml. Add an entry file to `safe_only` when another package
# must stay loadable as a plugin.
set -uo pipefail

cd "$(git rev-parse --show-toplevel)"
export NO_COLOR=1

mode="${1:?usage: calx-ci.sh check|fmt|test}"
mapfile -t files < <(git ls-files engine proxy tools plugin | grep '\.calx$')
if [ "${#files[@]}" -eq 0 ]; then
  echo "::error::No .calx files found under engine, proxy, tools or plugin."
  exit 1
fi
if ! bash plugin/get-sdk.sh; then
  echo "::error::Could not get Calcite's plugin SDK for plugin/ (plugin/get-sdk.sh)."
  exit 1
fi

calx --version
failed=()

summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"
  fi
}

finish() {
  # $1 is the line to print and to put on the job's summary page.
  echo "$1"
  summary "- ${RUNNER_OS:-local}: $1"
  if [ "${#failed[@]}" -gt 0 ]; then
    for f in "${failed[@]}"; do
      echo "::error file=$f::calx $mode failed for $f"
    done
    exit 1
  fi
}

case "$mode" in
  check)
    for f in "${files[@]}"; do
      if ! out="$(calx check "$f" 2>&1)"; then
        echo "::group::calx check $f failed"
        echo "$out"
        echo "::endgroup::"
        failed+=("$f")
      fi
    done
    safe_only=(engine/refract.calx plugin/refract_plugin.calx)
    for f in "${safe_only[@]}"; do
      if ! out="$(calx check --safe-only "$f" 2>&1)"; then
        echo "::group::calx check --safe-only $f failed"
        echo "$out"
        echo "::endgroup::"
        failed+=("$f (--safe-only)")
      fi
    done
    finish "calx check: ${#files[@]} files and ${#safe_only[@]} safe-only entries, ${#failed[@]} failed"
    ;;

  fmt)
    if ! calx fmt --check "${files[@]}"; then
      echo "::error::Some Calx files are not formatted. Run 'calx fmt' on them."
      failed+=("(see the list above)")
    fi
    finish "calx fmt --check: ${#files[@]} files, ${#failed[@]} problems"
    ;;

  test)
    tested=0
    skipped=0
    passed=0
    failed_tests=0
    for f in "${files[@]}"; do
      # `calx test` exits 1 for a file with no @test function, so those are left out. Only an
      # attribute at the start of a line counts, not the word in a comment.
      if ! grep -q -E '^[[:space:]]*@test([[:space:]]|$)' "$f"; then
        skipped=$((skipped + 1))
        continue
      fi
      tested=$((tested + 1))
      out="$(calx test "$f" 2>&1)"
      status=$?
      line="$(printf '%s\n' "$out" | grep -E '[0-9]+ passed, [0-9]+ failed' | tail -n 1)"
      if [[ "$line" =~ ([0-9]+)\ passed,\ ([0-9]+)\ failed ]]; then
        passed=$((passed + BASH_REMATCH[1]))
        failed_tests=$((failed_tests + BASH_REMATCH[2]))
      fi
      if [ "$status" -ne 0 ]; then
        echo "::group::calx test $f failed"
        echo "$out"
        echo "::endgroup::"
        failed+=("$f")
      else
        echo "ok  $f: ${line:-no tally printed}"
        if [ -z "$line" ]; then
          echo "::error file=$f::calx test passed but printed no tally"
          failed+=("$f")
        fi
      fi
    done
    if [ "$tested" -eq 0 ]; then
      echo "::error::No file with @test found, so nothing was tested."
      exit 1
    fi
    finish "calx test: $passed tests passed, $failed_tests failed, in $tested files ($skipped files have no tests)"
    ;;

  *)
    echo "unknown mode $mode"
    exit 2
    ;;
esac
