#!/usr/bin/env bash
# Fails unless the four files in <folder> (assets.js, live.js, THIRD_PARTY_LICENSES.txt,
# THIRD_PARTY_NOTICES.md) are the pinned ones (tools/demo-plugin/PINNED). The page job runs it on
# files it received from the plugin job, so that job is not trusted on its word
# (docs/specs/demo-page.md, DEMO-22).
#
#   tools/demo-plugin/verify-plugin.sh <folder>
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
dir="${1:?usage: verify-plugin.sh <folder>}"
pinned="${GAMESLATE_PLUGIN_PINNED:-$here/PINNED}"

for f in assets.js live.js THIRD_PARTY_LICENSES.txt THIRD_PARTY_NOTICES.md; do
  [ -f "$dir/$f" ] || { echo "$dir/$f is missing" >&2; exit 1; }
  key="$(echo "$f" | tr 'A-Z.' 'a-z_')_sha256"
  got="$(shasum -a 256 "$dir/$f" | cut -d' ' -f1)"
  want="$(grep "^${key}=" "$pinned" | cut -d= -f2 | grep -x '[0-9a-f]\{64\}' || true)"
  [ -n "$want" ] || { echo "$pinned has no $key" >&2; exit 1; }
  [ "$got" = "$want" ] || { echo "the plugin's $f is $got; PINNED has $want" >&2; exit 1; }
done
echo "the plugin is the pinned build"
