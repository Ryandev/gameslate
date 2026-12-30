#!/usr/bin/env bash
# Builds the engine twice from scratch with a build script, and fails unless both builds are the
# same bytes, are the pinned build (PINNED), and carry no path of the machine that built them.
# ci-build.sh runs it with build.sh; the test runs it with a stub.
#
#   tools/demo-engine/build-twice.sh <build script> <doom-wasm checkout> <work folder> <output folder>
#
# The build script is called as `<build script> <checkout> <folder>` and leaves
# <folder>/engine/websockets-doom.wasm and websockets-doom.js. The pin is read from PINNED beside
# this file, or from $MABEL_ENGINE_PINNED (a test's own).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
build="${1:?usage: build-twice.sh <build script> <checkout> <work folder> <output folder>}"
checkout="${2:?usage: build-twice.sh <build script> <checkout> <work folder> <output folder>}"
mkdir -p "${3:?usage: build-twice.sh <build script> <checkout> <work folder> <output folder>}" "${4:?usage: build-twice.sh <build script> <checkout> <work folder> <output folder>}"
work="$(cd "$3" && pwd)"
out="$(cd "$4" && pwd)"
pinned="${MABEL_ENGINE_PINNED:-$here/PINNED}"
# the path build.sh uses, whose comment says why it keeps the old name
cache="${MABEL_ENGINE_CACHE:-/tmp/gameslate-engine-emcache}"

sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
pin() { # <name>
  grep "^$1=" "$pinned" | cut -d= -f2 | grep -x '[0-9a-f]\{64\}' || { echo "$pinned has no $1" >&2; exit 1; }
}

for n in 1 2; do
  rm -rf "$cache" "$work/out$n"
  # the build's own output is kept: a failing configure or make must be readable in the log
  if ! "$build" "$checkout" "$work/out$n" > "$work/build$n.log" 2>&1; then
    tail -n 80 "$work/build$n.log" >&2
    echo "build $n failed" >&2
    exit 1
  fi
  tail -n 1 "$work/build$n.log"
done
for f in websockets-doom.wasm websockets-doom.js; do
  a="$(sha "$work/out1/engine/$f")"
  b="$(sha "$work/out2/engine/$f")"
  [ "$a" = "$b" ] || { echo "two builds of the same source differ in $f: $a, $b" >&2; exit 1; }
done

# no path of the machine that built it: the build's own folders, the user's home, the toolchain's,
# and any /tmp path but the fixed one the ports are built at (SDL records its source paths)
for f in websockets-doom.wasm websockets-doom.js; do
  for path in "$work" "${HOME:-/nonexistent-home}" "${EMSDK:-/nonexistent-emsdk}"; do
    if grep -aqF -- "$path" "$work/out1/engine/$f"; then
      echo "$f contains the build machine's path $path" >&2; exit 1
    fi
  done
  stray="$(grep -ao '/tmp/[A-Za-z0-9_./-]*' "$work/out1/engine/$f" | grep -vF "$cache" | head -3 || true)"
  [ -z "$stray" ] || { echo "$f contains /tmp paths: $stray" >&2; exit 1; }
done

# the one build the page reads (DEMO-04): a changed engine is a visible edit of PINNED
for kind in wasm js; do
  f="websockets-doom.$kind"
  got="$(sha "$work/out2/engine/$f")"
  want="$(pin "${kind}_sha256")"
  [ "$got" = "$want" ] || { echo "the engine's $f is $got; PINNED has $want" >&2; exit 1; }
done
rm -rf "$out/engine"
cp -R "$work/out2/engine" "$out/engine"
echo "engine wasm sha256: $(sha "$out/engine/websockets-doom.wasm")"
