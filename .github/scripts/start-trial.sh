#!/usr/bin/env bash
# Never for main. Plays some quick tests again and again from a cache whose files are old, as ci finds them, while one of
# them has to link and so clears the cache. Counts the programs that couldn't start, and says whether they were gone.
set -uo pipefail
export NO_COLOR=1
bash plugin/get-sdk.sh > /dev/null || exit 1
cache="$(cygpath -u "$CALX_CACHE" 2> /dev/null || echo "$CALX_CACHE")"
# What this makes is all there is, so a pass begins quickly.
rm -rf "$cache"
grep -l -E '^[[:space:]]*@test([[:space:]]|$)' $(git ls-files engine tools plugin | grep '\.calx$') |
  grep -v -E 'dig_speed|stand_in_test|looks_test|player_action_test' | head -110 > quick
mkdir -p new said
one() {
  local out="said/${1//\//_}"
  calx test --verbose "$1" > "$out" 2>&1
  if grep -q "^FAIL .*: it couldn't start" "$out"; then
    program="$(sed -n 's/^running //p' "$out" | tail -n 1 | tr -d '\r')"
    if [ -e "$program" ]; then there=there; else there=gone; fi
    echo "COULDN'T START $1, and its program is $there: $(basename "$program"); $(grep -c '^ok ' "$out") passed"
  elif grep -q '^FAIL ' "$out" || ! grep -q ' passed, 0 failed' "$out"; then echo "FAILED $1: $(tail -n 2 "$out" | tr '\n' ' ')"; fi
}
export -f one
programs() { find "$1/bin" -type f | grep -c -v -E '\.(pdb|dwarf)$'; }
CALX_CACHE_MB=8192 xargs -P "$(nproc)" -I{} bash -c 'one {}' < quick
echo "$(programs "$cache") programs for $(wc -l < quick) files, $(du -sm "$cache" | cut -f1) MB"
rm -rf "$cache.whole" && mv "$cache" "$cache.whole"
if [ -n "$MB" ]; then export CALX_CACHE_MB="$MB"; fi
end=$((SECONDS + 270)) n=0
while [ "$SECONDS" -lt "$end" ]; do
  n=$((n + 1))
  # Links to the same files take no time. The sources are new, as after a checkout, so calx reads and checks them.
  rm -rf "$cache" && cp -al "$cache.whole" "$cache"
  find "$cache" -type f -print0 | xargs -0 touch -d '1 hour ago'
  xargs touch < quick
  printf '@test\nfn it_is() {\n    assert(%s == %s)\n}\n' "$n" "$n" > new/first.calx
  { echo new/first.calx; shuf -n 24 quick; } | xargs -P "$(nproc)" -I{} bash -c 'one {}' | sed "s/^/pass $n: /"
  if [ "$n" -eq 1 ]; then echo "left after the first pass: $(programs "$cache") programs"; fi
done > passes
grep -v "^pass" passes; grep "^pass" passes | head -40
echo "RESULT limit ${MB:-as it is}: $(grep -c "COULDN'T" passes) couldn't start, $(grep -c "FAILED" passes) failed, in $n passes of 25 files"
