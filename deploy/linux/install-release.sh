#!/bin/sh
# The installer inside GameSlate's Linux tarball (docs/specs/linux-install.md). install.sh runs it
# after checking the release; run by hand from an unpacked tarball it installs that tarball:
#
#   sh install-release.sh --node <unpacked Node folder> --node-sha256 <its pinned sha256>
#
# Everything goes under your home folder, nothing needs root, and running it again changes only
# what differs. It says what it did, and never changes a system setting.
set -eu

NODE_DIR=''
NODE_SHA=''
while [ $# -gt 0 ]; do
  case "$1" in
    --node) NODE_DIR="${2:-}"; shift 2 ;;
    --node-sha256) NODE_SHA="${2:-}"; shift 2 ;;
    *) echo "usage: install-release.sh --node <folder> --node-sha256 <sha256>" >&2; exit 2 ;;
  esac
done

die() {
  echo "GameSlate install: $*" >&2
  exit 1
}

[ -n "$NODE_DIR" ] && [ -x "$NODE_DIR/bin/node" ] || die "--node must name an unpacked Node folder."
case "$NODE_SHA" in
  '' | *[!0-9a-f]*) die "--node-sha256 must be Node's sha256." ;;
esac
case "${HOME:-}" in
  /?*) ;;
  *) die "HOME isn't set to a folder." ;;
esac

HERE="$(cd "$(dirname "$0")" && pwd)"
VERSION="$(basename "$HERE")"
VERSION="${VERSION#gameslate-}"
DATA="$HOME/.local/share/gameslate"
BIN="$HOME/.local/bin"
UNIT_DIR="$HOME/.config/systemd/user"
SERVICE=gameslate.service
WAIT_SECONDS="${GAMESLATE_WAIT_SECONDS:-60}"
# the daemon reads other programs' memory through /proc: where the kernel says how far it may
YAMA_FILE="${GAMESLATE_YAMA_FILE:-/proc/sys/kernel/yama/ptrace_scope}"

DID=''
did() {
  echo "  $*"
  DID="yes"
}
unchanged() { echo "  $* (already as it should be)"; }

sha256_of() {
  if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1" | cut -d ' ' -f 1
  else shasum -a 256 "$1" | cut -d ' ' -f 1; fi
}
same_file() { [ -f "$2" ] && [ "$(sha256_of "$1")" = "$(sha256_of "$2")" ]; }
service_active() { systemctl --user is-active --quiet "$SERVICE"; }

umask 077
echo "Installing GameSlate $VERSION into $DATA"

# --- the folders, including the three the service's sandbox needs to exist before it starts ----------
for dir in "$DATA" "$DATA/installed" "$DATA/local-assets" "$DATA/downloads" "$BIN" "$UNIT_DIR"; do
  if [ -d "$dir" ]; then : ; else mkdir -p "$dir"; did "made $dir"; fi
done

# --- the program: replaced as a whole, and never the player's own folders beside it -----------------
RESTART=''
if [ -f "$DATA/.gameslate-version" ] && [ "$(cat "$DATA/.gameslate-version")" = "$VERSION" ] && [ -f "$DATA/gameslate.mjs" ]; then
  unchanged "GameSlate $VERSION is installed"
else
  if service_active; then
    systemctl --user stop "$SERVICE"
    did "stopped GameSlate to replace it"
  fi
  NEW="$DATA/.new-$$"
  rm -rf "$NEW"
  mkdir "$NEW"
  for item in gameslate.mjs quickjs.wasm webp_enc.wasm webp_enc.LICENSE THIRD_PARTY_LICENSES.txt web plugins; do
    cp -R "$HERE/$item" "$NEW/$item"
  done
  for item in LICENSE THIRD_PARTY_NOTICES.md; do
    if [ -e "$HERE/$item" ]; then cp "$HERE/$item" "$NEW/$item"; fi
  done
  for item in "$NEW"/*; do
    rm -rf "${DATA:?}/${item##*/}"
    mv "$item" "$DATA/${item##*/}"
  done
  rmdir "$NEW"
  echo "$VERSION" > "$DATA/.gameslate-version"
  did "installed GameSlate $VERSION"
  RESTART=yes
fi

# --- its own Node, the version install.sh checked against the tag's pin --------------------------------
if [ -x "$DATA/node/bin/node" ] && [ "$(cat "$DATA/node/.gameslate-node-sha256" 2> /dev/null || true)" = "$NODE_SHA" ]; then
  unchanged "Node $("$DATA/node/bin/node" --version) is installed"
else
  if [ -z "$RESTART" ] && service_active; then
    systemctl --user stop "$SERVICE"
    did "stopped GameSlate to replace its Node"
  fi
  rm -rf "$DATA/node"
  cp -R "$NODE_DIR" "$DATA/node"
  echo "$NODE_SHA" > "$DATA/node/.gameslate-node-sha256"
  did "installed Node $("$DATA/node/bin/node" --version), which only GameSlate uses"
  RESTART=yes
fi

# --- the command, and the service ---------------------------------------------------------------------
if same_file "$HERE/bin/gameslate" "$BIN/gameslate"; then
  unchanged "the gameslate command is in $BIN"
else
  cp "$HERE/bin/gameslate" "$BIN/gameslate"
  chmod 755 "$BIN/gameslate"
  did "put the gameslate command in $BIN"
fi

if same_file "$HERE/gameslate.service" "$UNIT_DIR/$SERVICE"; then
  unchanged "the $SERVICE user service is set up"
else
  cp "$HERE/gameslate.service" "$UNIT_DIR/$SERVICE"
  did "wrote the $SERVICE user service"
  RESTART=yes
fi

systemctl --user daemon-reload || die "systemd's user manager didn't answer. Log in at the computer (or with 'loginctl enable-linger') and run this again."
systemctl --user enable "$SERVICE" > /dev/null 2>&1 || die "couldn't enable $SERVICE: see 'systemctl --user status $SERVICE'."
if [ -n "$RESTART" ] || ! service_active; then
  systemctl --user restart "$SERVICE" || die "couldn't start GameSlate: see 'journalctl --user -u gameslate'."
  did "started GameSlate, and set it to start at every login"
else
  unchanged "GameSlate is running"
fi

# --- wait for it, then say where to find it ------------------------------------------------------------
STATUS="$(mktemp "${TMPDIR:-/tmp}/gameslate-status.XXXXXX")"
trap 'rm -f "$STATUS"' EXIT
trap 'exit 1' INT TERM HUP
answered=''
waited=0
while [ "$waited" -lt "$WAIT_SECONDS" ]; do
  if "$BIN/gameslate" status > "$STATUS" 2>&1; then answered=yes; break; fi
  sleep 1
  waited=$((waited + 1))
done
if [ -z "$answered" ]; then
  echo "GameSlate was installed but didn't answer within $WAIT_SECONDS seconds: see 'journalctl --user -u gameslate'." >&2
  exit 1
fi

echo
if [ -n "$DID" ]; then echo "GameSlate $VERSION is installed and running."; else echo "Nothing to change: GameSlate $VERSION was already installed and is running."; fi
echo
cat "$STATUS"
echo
"$DATA/node/bin/node" "$HERE/print-address.mjs" < "$STATUS" || echo "(couldn't draw the QR code: use the address above)"

case ":$PATH:" in
  *":$BIN:"*) ;;
  *) echo "Note: $BIN isn't on this shell's PATH yet, so type $BIN/gameslate (a new login usually adds it on Debian and Ubuntu)." ;;
esac

# --- the one thing the player may need to know -------------------------------------------------------
ptrace_scope="$(cat "$YAMA_FILE" 2> /dev/null || echo 0)"
case "$ptrace_scope" in
  0 | '' | *[!0-9]*) ;;
  *)
    echo
    echo "Note: this computer's kernel.yama.ptrace_scope is $ptrace_scope (Debian and Ubuntu set it to 1)."
    echo "GameSlate can then read only games it started itself: launch a game as"
    echo "  gameslate run -- <the game's command>"
    echo "(or through a Steam launch option that does), not one that is already running."
    echo "This installer leaves that setting alone."
    ;;
esac
