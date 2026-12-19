#!/usr/bin/env bash
# Builds the idtech1 plugin from the pinned commit of its repository (tools/demo-plugin/COMMIT),
# for the demo page, whose engine the released plugin cannot read yet (docs/specs/demo-page.md,
# DEMO-23). A build-time fetch only: the page's visitors make no request beyond their own origin.
#
#   tools/demo-plugin/build.sh <work folder>      -> <work folder>/plugin/dist/idtech1
#
# Needs git and yarn (corepack). The commit is checked after the fetch; the plugin's own lockfile
# pins its dependencies (`yarn install --immutable`).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
commit="$(tr -d '[:space:]' < "$here/COMMIT")"
case "$commit" in
  [0-9a-f]*) [ "${#commit}" -eq 40 ] || { echo "COMMIT is not a full sha" >&2; exit 1; } ;;
  *) echo "COMMIT is not a full sha" >&2; exit 1 ;;
esac

mkdir -p "${1:?usage: build.sh <work folder>}"
dir="$(cd "$1" && pwd)/plugin"
git init -q "$dir"
git -C "$dir" fetch -q --depth 1 https://github.com/Ryandev/gameslate-idtech1.git "$commit"
git -C "$dir" checkout -q FETCH_HEAD
[ "$(git -C "$dir" rev-parse HEAD)" = "$commit" ] || { echo "the plugin is not at $commit" >&2; exit 1; }
(cd "$dir" && yarn install --immutable && yarn build)
echo "plugin built from $commit -> $dir/dist/idtech1"
