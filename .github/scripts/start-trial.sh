#!/usr/bin/env bash
# Never for main. Plays the quick tests again and again from a cache whose files are old, as ci finds them, while the
# first of them has to link and so clears the cache. Counts the programs that couldn't start, and says whether they were gone.
set -uo pipefail
export NO_COLOR=1
bash plugin/get-sdk.sh > /dev/null || exit 1
cache="$(cygpath -u "$CALX_CACHE" 2> /dev/null || echo "$CALX_CACHE")"
grep -l -E '^[[:space:]]*@test([[:space:]]|$)' $(git ls-files engine tools plugin | grep '\.calx$') |
  grep -v -E 'dig_speed|stand_in_test|looks_test|player_action_test' | head -160 > quick
mkdir -p new said
one() {
  calx test --verbose "$1" > "said/${1//\//_}" 2>&1
  if grep -q "^FAIL .*: it couldn't start" "said/${1//\//_}"; then
    program="$(sed -n 's/^running //p' "said/${1//\//_}" | tail -n 1 | tr -d '\r')"
    if [ -e "$program" ]; then there=there; else there=gone; fi
    echo "COULDN'T START $1, and its program is $there: $program"
  elif grep -q '^FAIL ' "said/${1//\//_}"; then echo "FAILED $1"; fi
}
export -f one
CALX_CACHE_MB=8192 xargs -P "$(nproc)" -I{} bash -c 'one {}' < quick
echo "programs: $(ls "$cache/bin" | grep -c -v -E '\.(pdb|dwarf)$') for $(wc -l < quick) files, $(du -sm "$cache" | cut -f1) MB, of that $(du -sm "$cache/bin" | cut -f1) programs and $(du -sm "$cache/obj" | cut -f1) objects"
rm -rf "$cache.whole" && cp -a "$cache" "$cache.whole"
if [ -n "$MB" ]; then export CALX_CACHE_MB="$MB"; fi
end=$((SECONDS + 200)) n=0 took=0
while [ "$SECONDS" -lt "$end" ]; do
  n=$((n + 1))
  rm -rf "$cache" && cp -a "$cache.whole" "$cache"
  find "$cache" -type f -print0 | xargs -0 touch -d '1 hour ago'
  printf '@test\nfn it_is() {\n    assert(%s == %s)\n}\n' "$n" "$n" > new/first.calx
  began="$(date +%s%N)"
  { echo new/first.calx; cat quick; } | xargs -P "$(nproc)" -I{} bash -c 'one {}'
  took=$((took + ($(date +%s%N) - began) / 1000000))
  if [ "$n" -eq 1 ]; then echo "left after the first pass: $(ls "$cache/bin" | grep -c -v -E '\.(pdb|dwarf)$') programs"; fi
done > passes
sort passes | uniq -c | sort -rn | head -40
echo "RESULT limit ${MB:-as it is}: $(grep -c "COULDN'T" passes) couldn't start in $n passes of $(wc -l < quick) files, $((took / n)) ms a pass"
