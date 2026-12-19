#!/bin/sh
# Verifies everything docs/dev/CALX.md quotes: every test file passes, every errors/ file is
# rejected with the message its first line promises, the failures/ file fails with the text it
# promises, and every file is formatted.
#   sh docs/dev/calx-examples/check.sh                 (from any folder)
#   SKIP_NET=1 sh docs/dev/calx-examples/check.sh      skips 09_std_http.calx (needs the internet)
cd "$(dirname "$0")" || exit 2
bad=0
scratch=$(mktemp -d)

for f in [0-9]*.calx layout/app/main.calx layout/codec/codec.calx layout/codec/varint.calx \
         layout/codec/steps/s001_002.calx handlers/main.calx attrs/main.calx; do
    if [ -n "$SKIP_NET" ] && [ "$f" = 09_std_http.calx ]; then continue; fi
    if out=$(calx test "$f" 2>&1); then
        echo "ok    $f: $(echo "$out" | tail -1)"
    else
        echo "FAIL  $f"; echo "$out" | tail -5; bad=1
    fi
done

# Each file under errors/ must be refused with the message in its first line, as `calx check`
# prints it. A line `// flags: ...` gives the options. A file that cannot even be parsed is kept
# as .calx.txt, so that `calx fmt` of the repository does not choke on it, and checked from a copy.
for f in errors/e*.calx errors/e*.calx.txt attrs/refuses.calx; do
    want=$(head -1 "$f" | sed 's|^// expect: error: ||')
    flags=$(sed -n 's|^// flags: ||p' "$f")
    case "$f" in
        *.txt) cp "$f" "$scratch/case.calx"; out=$(calx check $flags "$scratch/case.calx" 2>&1) ;;
        *) out=$(calx check $flags "$f" 2>&1) ;;
    esac
    case "$out" in
        *"$want"*) echo "ok    $f" ;;
        *) echo "FAIL  $f: wanted: $want"; echo "$out" | head -3; bad=1 ;;
    esac
done

# A file of tests that fail on purpose; `calx test` must fail and print the text in line 1.
for f in failures/*.calx.txt; do
    want=$(head -1 "$f" | sed 's|^// expect: panic at: ||')
    cp "$f" "$scratch/failing.calx"
    if out=$(calx test "$scratch/failing.calx" 2>&1); then
        echo "FAIL  $f passed, and should fail"; bad=1
    else
        case "$out" in
            *"$want"*) echo "ok    $f" ;;
            *) echo "FAIL  $f: wanted: $want"; bad=1 ;;
        esac
    fi
done
rm -rf "$scratch"

files="[0-9]*.calx layout handlers attrs errors"
if calx fmt --check $files >/dev/null 2>&1; then
    echo "ok    calx fmt --check"
else
    echo "FAIL  calx fmt --check"; calx fmt --check $files 2>&1 | head; bad=1
fi
if command -v node >/dev/null 2>&1; then
    if node check_quotes.mjs >/dev/null; then echo "ok    check_quotes.mjs: every block of CALX.md is in its file"; else echo "FAIL  check_quotes.mjs"; node check_quotes.mjs | head; bad=1; fi
fi
exit $bad
