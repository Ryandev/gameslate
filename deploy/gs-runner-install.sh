#!/usr/bin/env bash
# Sets up the gaming PC as a check runner (docs/remote-check.md), run there by
# `yarn runner:setup` (tools/runner-setup.mjs), which first copies the runner's files into
# $RUNNER/incoming. Everything lives in one folder, ~/gameslate-runner: Node, corepack's yarn,
# the repos' mirrors, run folders and caches. No sudo, nothing outside it; deleting the folder
# undoes it all. Safe to run again: Node is fetched only when the version differs.
# Decided by the maintainer, 2026-12-23: "yes", to the runner in ~/gameslate-runner with Node there.
set -euo pipefail
# the shared runner, or a developer's own (GAMESLATE_RUNNER_DIR, tools/remote-check.mjs's runnerDir)
RUNNER="$HOME/${GAMESLATE_RUNNER_DIR:-gameslate-runner}"
NODE_VERSION=24.5.0
# node-v24.5.0-linux-x64.tar.xz, from https://nodejs.org/dist/v24.5.0/SHASUMS256.txt (2026-12-23);
# the download is checked against this and against the SHASUMS256 fetched beside it
NODE_SHA256=32edb1f2aeaf8ea0d484af33bf3b5d8330d7d33c9cd8c70f811b8a643822e613
# the yarn the repos pin (packageManager), fetched into corepack's cache ahead of the first run
YARN_VERSION=4.14.1

# the runner's folder is the player's alone: logs hold whole test outputs
install -d -m 700 "$RUNNER"
chmod 700 "$RUNNER"
mkdir -p "$RUNNER"/{bin,lib,repos,runs,homes,temp,cache,results,logs,corepack,yarn-global,shims,downloads,browsers,presets}
install -d -m 700 "$RUNNER/sockets"
chmod 700 "$RUNNER/sockets"
# the slot markers, like wait-for-quiet's, are read only from a folder no one else can write
install -d -m 700 "$RUNNER/slots"
chmod 700 "$RUNNER/slots"

if [ "$("$RUNNER/node/bin/node" --version 2>/dev/null || true)" != "v$NODE_VERSION" ]; then
  tarball="node-v$NODE_VERSION-linux-x64.tar.xz"
  dl=$(mktemp -d "$RUNNER/downloads/node-XXXXXX")
  curl -fsSL -o "$dl/$tarball" "https://nodejs.org/dist/v$NODE_VERSION/$tarball"
  curl -fsSL -o "$dl/SHASUMS256.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"
  published=$(awk -v f="$tarball" '$2 == f { print $1 }' "$dl/SHASUMS256.txt")
  [ "$published" = "$NODE_SHA256" ] || { echo "SHASUMS256.txt lists $published for $tarball, not the pinned $NODE_SHA256" >&2; exit 1; }
  (cd "$dl" && echo "$NODE_SHA256  $tarball" | sha256sum -c --quiet)
  tar -xJf "$dl/$tarball" -C "$dl"
  rm -rf "$RUNNER/node"
  mv "$dl/node-v$NODE_VERSION-linux-x64" "$RUNNER/node"
  rm -rf "$dl"
fi
echo "node $("$RUNNER/node/bin/node" --version)"

export PATH="$RUNNER/node/bin:$PATH" COREPACK_HOME="$RUNNER/corepack" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
corepack enable --install-directory "$RUNNER/shims" yarn
corepack install -g "yarn@$YARN_VERSION" >/dev/null
echo "yarn $("$RUNNER/shims/yarn" --version)"

# the identity the checks' own test commits use; the player's ~/.gitconfig is never read
git config -f "$RUNNER/gitconfig" user.name "GameSlate check runner"
git config -f "$RUNNER/gitconfig" user.email "runner@localhost"
git config -f "$RUNNER/gitconfig" init.defaultBranch main

mv -f "$RUNNER"/incoming/*.mjs "$RUNNER/lib/"
# the remote demo's Chromium (tools/remote-check-demo.mjs), installed by the laptop's Playwright:
# Chromium only, as WebKit's software rendering finds no EGL driver here (2026-12-23)
rm -rf "$RUNNER/playwright-core"
mv "$RUNNER/incoming/playwright-core" "$RUNNER/playwright-core"
PLAYWRIGHT_BROWSERS_PATH="$RUNNER/browsers" "$RUNNER/node/bin/node" "$RUNNER/playwright-core/cli.js" \
  install chromium chromium-headless-shell
# the version the runner checks a demo's tree against (guardPlaywright, tools/remote-check-demo.mjs)
"$RUNNER/node/bin/node" -p 'require(process.argv[1]).version' "$RUNNER/playwright-core/package.json" > "$RUNNER/browsers/.playwright-version"
echo "playwright $(PLAYWRIGHT_BROWSERS_PATH="$RUNNER/browsers" "$RUNNER/node/bin/node" "$RUNNER/playwright-core/cli.js" --version)"
mv -f "$RUNNER/incoming/gs-check" "$RUNNER/bin/gs-check"
mv -f "$RUNNER/incoming/gs-runner-shasum" "$RUNNER/shims/shasum"
mv -f "$RUNNER/incoming/gs-runner-busctl" "$RUNNER/shims/busctl"
chmod +x "$RUNNER/bin/gs-check" "$RUNNER/shims/shasum" "$RUNNER/shims/busctl"
rmdir "$RUNNER/incoming"
# checks run in a bubblewrap sandbox (tools/remote-check-sandbox.mjs): ChimeraOS ships bwrap
command -v bwrap >/dev/null || { echo "no bwrap on this machine: checks can't be sandboxed" >&2; exit 1; }
# when it was installed: a developer's own runner (not ~/gameslate-runner) stops taking checks a
# day later (deploy/gs-check), so an unlanded runner can't stay in use
touch "$RUNNER/installed"
# the slot markers every runner on the PC shares, in the shared runner's folder
install -d -m 700 "$HOME/gameslate-runner/slots"
# the runner itself must start, with every module it imports: a "ready" or the setup fails
[ "$("$RUNNER/bin/gs-check" ping)" = ready ] || { echo "the runner doesn't start (above)" >&2; exit 1; }
echo "runner ready"
