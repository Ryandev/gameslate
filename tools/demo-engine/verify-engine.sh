#!/usr/bin/env bash
# Fails unless the engine in <folder> (websockets-doom.wasm, websockets-doom.js) is the pinned
# build: the page job runs it on an engine it received from another job, so that job is not
# trusted on its word (docs/specs/demo-page.md, DEMO-22).
#
#   tools/demo-engine/verify-engine.sh <engine folder>
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
dir="${1:?usage: verify-engine.sh <engine folder>}"
pinned="${GAMESLATE_ENGINE_PINNED:-$here/PINNED}"

for kind in wasm js; do
  f="$dir/websockets-doom.$kind"
  [ -f "$f" ] || { echo "$f is missing" >&2; exit 1; }
  got="$(shasum -a 256 "$f" | cut -d' ' -f1)"
  want="$(grep "^${kind}_sha256=" "$pinned" | cut -d= -f2 | grep -x '[0-9a-f]\{64\}' || true)"
  [ -n "$want" ] || { echo "$pinned has no ${kind}_sha256" >&2; exit 1; }
  [ "$got" = "$want" ] || { echo "the engine's websockets-doom.$kind is $got; PINNED has $want" >&2; exit 1; }
done
echo "the engine is the pinned build"
