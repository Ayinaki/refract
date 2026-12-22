#!/usr/bin/env bash
# Installs one pinned Calx release and its clang/lld toolchain, on a Linux or Windows x64 or ARM64 runner.
#
#   CALX_RELEASE   the release tag to install, such as v0.1.0-nightly.202612171854 (required)
#   CALX_DEST      where to put it (default: ~/.calx, where `calx` looks for its std and runtime)
#
# This does what https://calxlang.com/install.sh does, with the version pinned and both downloads
# checked against the SHA-256 files published with the release. It does nothing when CALX_DEST
# already holds that release with its toolchain, which is what a restored cache looks like.
set -euo pipefail

release="${CALX_RELEASE:?set CALX_RELEASE to a release tag such as v0.1.0-nightly.202612171854}"
version="${release#v}"
dest="${CALX_DEST:-$HOME/.calx}"
base="https://github.com/ellipog/calx/releases/download/$release"

case "$(uname -s)" in
  Linux*) os=linux; ext=tar.gz; exe=calx ;;
  MINGW* | MSYS* | CYGWIN*) os=windows; ext=zip; exe=calx.exe ;;
  *)
    echo "::error::No Calx release is used on $(uname -s) here."
    exit 1
    ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *)
    echo "::error::No Calx release is used on $(uname -m) here."
    exit 1
    ;;
esac
target="$os-$arch"

if [ -x "$dest/bin/$exe" ] && [ -d "$dest/toolchain" ] && [ "$(tr -d '\r\n' < "$dest/VERSION" 2>/dev/null)" = "$version" ]; then
  echo "Calx $version is already in $dest."
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

# GitHub's release downloads fail now and then; try a few times before giving up.
fetch() {
  for attempt in 1 2 3 4 5; do
    if curl --fail --location --silent --show-error "$base/$1" -o "$1"; then
      return 0
    fi
    sleep $((attempt * 5))
  done
  echo "::error::Could not download $1 from Calx $release."
  return 1
}

verify() {
  # The .sha256 files read "<hash>  <name>"; a toolchain's hash is in toolchain.txt instead.
  printf '%s  %s\n' "$1" "$2" | sha256sum -c -
}

archive="calx-$version-$target.$ext"
fetch "$archive"
fetch "$archive.sha256"
verify "$(cut -d' ' -f1 < "$archive.sha256" | tr -d '\r')" "$archive"

mkdir unpacked
if [ "$ext" = zip ]; then
  # Git Bash's tar cannot read zip. Git for Windows brings unzip; 7-Zip and PowerShell are fallbacks.
  if command -v unzip > /dev/null; then
    unzip -q "$archive" -d unpacked
  elif command -v 7z > /dev/null; then
    7z x -o"$(cygpath -w "$work/unpacked")" "$archive" > /dev/null
  else
    powershell.exe -NoProfile -Command "Expand-Archive -LiteralPath '$(cygpath -w "$work/$archive")' -DestinationPath '$(cygpath -w "$work/unpacked")'"
  fi
else
  tar -xzf "$archive" -C unpacked
fi

# The toolchain is a download of its own: its file name and SHA-256 are the first two lines of
# toolchain.txt in the archive.
manifest="unpacked/calx/toolchain.txt"
[ -f "$manifest" ] || { echo "::error::Calx $release has no toolchain.txt."; exit 1; }
tc_file="$(sed -n '1{s/\r$//;p;}' "$manifest")"
tc_sum="$(sed -n '2{s/\r$//;p;}' "$manifest")"
if [[ ! "$tc_file" =~ ^calx-toolchain-[a-zA-Z0-9._-]+\.tar\.xz$ || ! "$tc_sum" =~ ^[a-f0-9]{64}$ ]]; then
  echo "::error::toolchain.txt of Calx $release is not in the form this script reads."
  exit 1
fi
fetch "$tc_file"
verify "$tc_sum" "$tc_file"
mkdir unpacked/calx/toolchain
# --force-local: a Windows path has a colon, which GNU tar takes for a remote host.
tar --force-local -xJf "$tc_file" -C unpacked/calx/toolchain --strip-components=1

rm -rf "$dest"
mkdir -p "$(dirname "$dest")"
mv unpacked/calx "$dest"
echo "Installed Calx $version in $dest."
