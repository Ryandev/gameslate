#!/usr/bin/env bash
# Builds the demo page's game engine: cloudflare/doom-wasm (a WebAssembly port of Chocolate Doom,
# GPL-2) at the pinned commit, with gameslate.patch, by Emscripten 3.1.74.
#
#   tools/demo-engine/build.sh <checkout of doom-wasm at the pinned commit> <output folder>
#
# Needs emcc 3.1.74 on PATH (source emsdk_env.sh first), autoconf, automake and pkg-config.
# Writes <output>/ : the page (index.html, shell.js, shell.css), the engine
# (websockets-doom.js, .wasm), engine.json (the wasm's sha256), and source/ (what the GPL source
# offer points at). Nothing is downloaded here; the checkout is the caller's.
set -euo pipefail

PINNED=65e0d3ae
EMSCRIPTEN=3.1.74

here="$(cd "$(dirname "$0")" && pwd)"
checkout="$(cd "${1:?usage: build.sh <doom-wasm checkout> <output folder>}" && pwd)"
mkdir -p "${2:?usage: build.sh <doom-wasm checkout> <output folder>}"
out="$(cd "$2" && pwd)"

head="$(git -C "$checkout" rev-parse HEAD)"
case "$head" in
  "$PINNED"*) ;;
  *) echo "the checkout is at $head, not $PINNED" >&2; exit 1 ;;
esac
if [ -n "$(git -C "$checkout" status --porcelain)" ]; then
  echo "the checkout has changes; build from a clean one" >&2; exit 1
fi
emcc --version | head -1 | grep -q "$EMSCRIPTEN" || { echo "emcc is not $EMSCRIPTEN" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git -C "$checkout" archive HEAD | tar -x -C "$work"
(cd "$work" && patch -p1 --no-backup-if-mismatch < "$here/gameslate.patch")

# no debug info and no path of this machine in the build: the source is "/src" in anything the compiler records
export CFLAGS="-g0 -ffile-prefix-map=$work=/src"
export LDFLAGS="-g0 -Wl,-Map=$work/engine.map"
# the ports (SDL2 and the rest) are built by emcc from its own cache: the same rule for them
# SDL2 and the rest are built by emcc into its cache, and SDL records the path of its own source
# files (assertion messages) in the wasm: the cache goes at one fixed path, so the same inputs give
# the same bytes. (The path differs between macOS, where /tmp is /private/tmp, and Linux: a wasm
# is the same on one kind of machine; the CI's Linux build is the one the site ships and pins.)
export EM_CACHE="${GAMESLATE_ENGINE_CACHE:-/tmp/gameslate-engine-emcache}"
cache="$EM_CACHE"
export EMCC_CFLAGS="-ffile-prefix-map=$cache=/emcache -ffile-prefix-map=$EMSDK=/emsdk -ffile-prefix-map=$work=/src"
export SOURCE_DATE_EPOCH=0
(
  cd "$work"
  emconfigure autoreconf -fiv
  ac_cv_exeext=".html" emconfigure ./configure --host=none-none-none
  emmake make -j"$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)"
)

rm -rf "$out/engine"
mkdir -p "$out/engine/source"
cp "$work/src/websockets-doom.js" "$work/src/websockets-doom.wasm" "$out/engine/"
cp "$here/shell.template" "$out/engine/index.html"
cp "$here/shell.js" "$here/shell.css" "$out/engine/"
cp "$here/gameslate.patch" "$here/build.sh" "$here/shell.template" "$here/shell.js" "$here/shell.css" "$out/engine/source/"
cp "$work/config.h" "$out/engine/source/config.h"
sha="$(shasum -a 256 "$out/engine/websockets-doom.wasm" | cut -d' ' -f1)"
# where the engine keeps the globals GameSlate reads: from the linker's map, so nothing is guessed
symbols=""
for name in players consoleplayer gamestate gameskill gameepisode gamemap leveltime totalkills \
  totalitems totalsecret sectors numsectors menuactive demoplayback thinkercap gametic; do
  addr="$(awk -v n="$name" 'NF==4 && $2=="0" && $4==n { print $1 }' "$work/engine.map")"
  [ "$(printf '%s\n' "$addr" | wc -l)" -eq 1 ] && [ -n "$addr" ] || { echo "no single address for $name in the link map" >&2; exit 1; }
  symbols="$symbols\"$name\":$((16#$addr)),"
done
printf '{"wasmSha256":"%s","sourceOffer":"engine/source/SOURCE.txt","symbols":{%s}}\n' "$sha" "${symbols%,}" > "$out/engine/engine.json"
cat > "$out/engine/source/SOURCE.txt" <<TXT
This engine is cloudflare/doom-wasm (https://github.com/cloudflare/doom-wasm), commit $head,
a port of Chocolate Doom, under the GNU GPL version 2. The source is that commit plus
gameslate.patch (beside this file), built by build.sh with Emscripten $EMSCRIPTEN. The config.h
the build generated is here too. The wasm's sha256 is $sha.
TXT
echo "wasm sha256: $sha"
