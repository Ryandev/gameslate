#!/usr/bin/env bash
# Builds the demo page's game engine: cloudflare/doom-wasm (a WebAssembly port of Chocolate Doom,
# GPL-2) at the pinned commit, with mabel.patch, by Emscripten 3.1.74.
#
#   tools/demo-engine/build.sh <checkout of doom-wasm at the pinned commit> <output folder>
#
# Needs emcc 3.1.74 on PATH (source emsdk_env.sh first), autoconf, automake and pkg-config.
# Writes <output>/ : the page (index.html, shell.js, shell.css), the engine
# (websockets-doom.js, .wasm), engine.json (the wasm's sha256 and where the engine's globals
# are), and source/ (the complete corresponding source the GPL source offer points at: the
# upstream tree at the pinned commit, the patch, the scripts, config.h, the notices of the engine
# and of each library built into it). Nothing is downloaded here; the checkout is the caller's.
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
(cd "$work" && patch -p1 --no-backup-if-mismatch < "$here/mabel.patch")

# no debug info and no path of this machine in the build: the source is "/src" in anything the compiler records
export CFLAGS="-g0 -ffile-prefix-map=$work=/src"
export LDFLAGS="-g0 -Wl,-Map=$work/engine.map"
# SDL2 and the rest (the ports) are built by emcc into its cache, and SDL records the path of its
# own source files (assertion messages) in the wasm: the cache goes at one fixed path, so the same
# inputs give the same bytes, and that path (never the machine's own) is the only /tmp path in it.
# It keeps the app's old name: another path is another wasm, and PINNED and the plugin's memory
# layout name this one. Change it only with a new pin of both.
export EM_CACHE="${MABEL_ENGINE_CACHE:-/tmp/gameslate-engine-emcache}"
cache="$EM_CACHE"
export EMCC_CFLAGS="-ffile-prefix-map=$cache=/emcache -ffile-prefix-map=${EMSDK:-/nonexistent}=/emsdk -ffile-prefix-map=$work=/src"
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
# the complete corresponding source (GPL-2 section 3): the upstream tree at the pinned commit
# itself, so the offer stands if the fork's repository goes, and everything that builds it
git -C "$checkout" archive --format=tar HEAD | gzip -n > "$out/engine/source/doom-wasm-$head.tar.gz"
cp "$here/mabel.patch" "$here/build.sh" "$here/ci-build.sh" "$here/build-twice.sh" "$here/PINNED" "$here/SOURCE-PINNED" \
  "$here/shell.template" "$here/shell.js" "$here/shell.css" "$out/engine/source/"
cp "$work/config.h" "$out/engine/source/config.h"
# the engine's own notices (GPL-2 section 1: each copy carries its notices), from the checkout
for f in COPYING.md AUTHORS.md README.md; do
  [ -f "$checkout/$f" ] || { echo "the checkout has no $f" >&2; exit 1; }
  cp "$checkout/$f" "$out/engine/source/$f"
done
# the libraries linked in are not GPL: their own licences, from where emcc built them (the cache)
# and from the toolchain (Emscripten's runtime, and its libc, musl)
mkdir -p "$out/engine/source/licences"
licence() { # <label> <file>
  [ -f "$2" ] || { echo "no licence file for $1 at $2" >&2; exit 1; }
  cp "$2" "$out/engine/source/licences/$1"
}
port() { # <label> <port folder> <file name>
  f="$(find "$cache/ports/$2" -maxdepth 2 -name "$3" | sort | head -1)"
  licence "$1" "$f"
}
port SDL2-LICENSE.txt sdl2 LICENSE.txt
port SDL2_mixer-LICENSE.txt sdl2_mixer LICENSE.txt
port SDL2_net-COPYING.txt sdl2_net COPYING.txt
port libogg-COPYING ogg COPYING
port libvorbis-COPYING vorbis COPYING
licence Emscripten-LICENSE "${EMSDK:?emsdk_env.sh was not sourced}/upstream/emscripten/LICENSE"
licence musl-COPYRIGHT "$EMSDK/upstream/emscripten/system/lib/libc/musl/COPYRIGHT"
sha="$(shasum -a 256 "$out/engine/websockets-doom.wasm" | cut -d' ' -f1)"
# where the engine keeps its global data, from the linker's map, so nothing is guessed: every
# global with one address (the plugin picks the names its offsets use, and checks them against
# this build's sha256; the build names none of them)
symbols="$(awk 'NF==4 && $2=="0" && $4 ~ /^[A-Za-z_][A-Za-z0-9_]*$/ { n[$4]++; a[$4]=$1 }
  END { for (k in n) if (n[k]==1) printf "%s %s\n", k, a[k] }' "$work/engine.map" | LC_ALL=C sort |
  while read -r name addr; do printf '"%s":%d,' "$name" "$((16#$addr))"; done)"
[ -n "$symbols" ] || { echo "the link map has no symbols" >&2; exit 1; }
js_sha="$(shasum -a 256 "$out/engine/websockets-doom.js" | cut -d' ' -f1)"
printf '{"wasmSha256":"%s","jsSha256":"%s","sourceOffer":"engine/source/SOURCE.txt","symbols":{%s}}\n' "$sha" "$js_sha" "${symbols%,}" > "$out/engine/engine.json"
emsdk_commit="$(git -C "$EMSDK" rev-parse HEAD 2>/dev/null || echo 'not recorded (emsdk is not a checkout here)')"
cat > "$out/engine/source/SOURCE.txt" <<TXT
This engine is cloudflare/doom-wasm (https://github.com/cloudflare/doom-wasm), commit $head,
a port of Chocolate Doom, under the GNU GPL version 2 or later (COPYING.md, AUTHORS.md and
README.md of that source are beside this file). The source is that commit (doom-wasm-$head.tar.gz,
beside this file: the tree itself) plus mabel.patch, built by build.sh, which ci-build.sh
runs (build-twice.sh builds it twice and compares), with Emscripten $EMSCRIPTEN from emsdk commit
$emsdk_commit. The config.h the build generated is here too. The wasm's sha256 is $sha; the JS
glue's is $js_sha (PINNED holds both, and a build that gives others is refused).

The wasm also contains libraries that are not GPL: SDL2 (zlib), SDL2_mixer (zlib), SDL2_net (zlib),
libogg and libvorbis (BSD), Emscripten's runtime (MIT) and its libc, musl (MIT). Their licences
are in licences/ beside this file.
TXT
echo "wasm sha256: $sha"
