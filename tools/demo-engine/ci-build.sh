#!/usr/bin/env bash
# The engine build as CI runs it (and anyone can): fetches emsdk and doom-wasm at their pinned
# commits, installs Emscripten 3.1.74, builds the engine twice from scratch (build-twice.sh) and
# fails unless both builds are byte for byte the same and are the pinned one (PINNED), then leaves
# the result in <output folder>/engine.
#
#   tools/demo-engine/ci-build.sh <work folder> <output folder>
#
# Needs git, python3, autoconf, automake, libtool and pkg-config. The sources are checked by the
# commit they are at. The toolchain's binaries (emsdk's downloads) are not checked by a hash of
# their own: the build's output is, against PINNED, so a toolchain that builds anything else is
# refused (the site's page job takes the engine from here only after that check).
set -euo pipefail

EMSDK_COMMIT=7f4280111b8477703938110161e480c85229f710   # emscripten-core/emsdk
DOOM_COMMIT=65e0d3ae2ffa604155eebd96ed40da6567bd08f4     # cloudflare/doom-wasm

here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "${1:?usage: ci-build.sh <work folder> <output folder>}" "${2:?usage: ci-build.sh <work folder> <output folder>}"
work="$(cd "$1" && pwd)"
out="$(cd "$2" && pwd)"

fetch() { # <url> <commit> <folder>
  git init -q "$3"
  git -C "$3" fetch -q --depth 1 "$1" "$2"
  git -C "$3" checkout -q FETCH_HEAD
  [ "$(git -C "$3" rev-parse HEAD)" = "$2" ] || { echo "$1 is not at $2" >&2; exit 1; }
}
fetch https://github.com/emscripten-core/emsdk.git "$EMSDK_COMMIT" "$work/emsdk"
fetch https://github.com/cloudflare/doom-wasm.git "$DOOM_COMMIT" "$work/doom-wasm"

"$work/emsdk/emsdk" install 3.1.74
"$work/emsdk/emsdk" activate 3.1.74
# shellcheck disable=SC1091
source "$work/emsdk/emsdk_env.sh"

"$here/build-twice.sh" "$here/build.sh" "$work/doom-wasm" "$work" "$out"
