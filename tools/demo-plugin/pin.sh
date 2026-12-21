#!/usr/bin/env bash
# Writes tools/demo-plugin/PINNED from the build of the commit in COMMIT: the four files' sha256
# and the source archive's (`source_tar_sha256`, the sha256 of `git archive --format=tar` of that
# commit), in one step. Run it after changing COMMIT, then read `git diff tools/demo-plugin/PINNED`
# as the review of what the page will now run (docs/specs/demo-page.md, DEMO-22, DEMO-45).
#
#   tools/demo-plugin/pin.sh <work folder>
#
# It builds with build.sh (the commit must be on the plugin repository's main), so it takes the
# same environment: GAMESLATE_PLUGIN_REPO, GAMESLATE_PLUGIN_COMMIT, GAMESLATE_PLUGIN_BUILD. The file
# written is $GAMESLATE_PLUGIN_PINNED (a test's own) or PINNED beside this file.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
pinned="${GAMESLATE_PLUGIN_PINNED:-$here/PINNED}"
mkdir -p "${1:?usage: pin.sh <work folder>}"
work="$(cd "$1" && pwd)"

"$here/build.sh" "$work" >&2
dist="$work/plugin/dist/idtech1"
{
  for f in assets.js live.js THIRD_PARTY_LICENSES.txt THIRD_PARTY_NOTICES.md; do
    [ -f "$dist/$f" ] || { echo "$dist/$f is missing" >&2; exit 1; }
    echo "$(echo "$f" | tr 'A-Z.' 'a-z_')_sha256=$(shasum -a 256 "$dist/$f" | cut -d' ' -f1)"
  done
  echo "source_tar_sha256=$(git -C "$work/plugin" archive --format=tar HEAD | shasum -a 256 | cut -d' ' -f1)"
} > "$pinned.new"
mv "$pinned.new" "$pinned"
echo "wrote $pinned" >&2
