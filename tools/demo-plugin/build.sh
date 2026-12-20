#!/usr/bin/env bash
# Builds the idtech1 plugin from the pinned commit of its repository (tools/demo-plugin/COMMIT),
# for the demo page, whose engine the released plugin cannot read yet (docs/specs/demo-page.md,
# DEMO-23). A build-time fetch only: the page's visitors make no request beyond their own origin.
#
#   tools/demo-plugin/build.sh <work folder> [<output folder>]
#     -> <work folder>/plugin/dist/idtech1, and, when an output folder is given, only the four
#        files the page ships (assets.js, live.js, THIRD_PARTY_LICENSES.txt,
#        THIRD_PARTY_NOTICES.md) and the source tarball in <output folder>/idtech1, checked
#        against PINNED (the tarball by the sha256 of its tar, which does not depend on gzip)
#
# The commit must be a full sha and on the plugin repository's main (`git merge-base
# --is-ancestor`): GitHub serves commits of a fork through the parent's address, so a full sha
# alone does not prove a commit is first-party. The plugin's own lockfile pins its dependencies
# (`yarn install --immutable`).
#
# For the tests: GAMESLATE_PLUGIN_REPO (the repository's address), GAMESLATE_PLUGIN_COMMIT (a
# file holding the commit), GAMESLATE_PLUGIN_BUILD (the build command).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="${GAMESLATE_PLUGIN_REPO:-https://github.com/Ryandev/gameslate-idtech1.git}"
commit="$(tr -d '[:space:]' < "${GAMESLATE_PLUGIN_COMMIT:-$here/COMMIT}")"
case "$commit" in
  [0-9a-f]*) [ "${#commit}" -eq 40 ] || { echo "COMMIT is not a full sha" >&2; exit 1; } ;;
  *) echo "COMMIT is not a full sha" >&2; exit 1 ;;
esac

mkdir -p "${1:?usage: build.sh <work folder> [<output folder>]}"
dir="$(cd "$1" && pwd)/plugin"
git init -q "$dir"
git -C "$dir" fetch -q "$repo" main:refs/remotes/origin/main
git -C "$dir" fetch -q "$repo" "$commit"
git -C "$dir" checkout -q FETCH_HEAD
[ "$(git -C "$dir" rev-parse HEAD)" = "$commit" ] || { echo "the plugin is not at $commit" >&2; exit 1; }
git -C "$dir" merge-base --is-ancestor "$commit" refs/remotes/origin/main || {
  echo "$commit is not on the main branch of $repo: pin a commit that has been merged there" >&2
  exit 1
}
(cd "$dir" && eval "${GAMESLATE_PLUGIN_BUILD:-yarn install --immutable && yarn build}")
echo "plugin built from $commit -> $dir/dist/idtech1"

if [ -n "${2:-}" ]; then
  out="$2/idtech1"
  rm -rf "$out"
  mkdir -p "$out"
  for f in assets.js live.js THIRD_PARTY_LICENSES.txt THIRD_PARTY_NOTICES.md; do
    cp "$dir/dist/idtech1/$f" "$out/$f"
  done
  # the plugin's source at that commit, offered beside the engine's (docs/specs/demo-page.md)
  git -C "$dir" archive --format=tar HEAD | gzip -n > "$out/idtech1-plugin-source-$commit.tar.gz"
  "$here/verify-plugin.sh" "$out"
fi
