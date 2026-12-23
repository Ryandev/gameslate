#!/bin/sh
# The installer inside GameSlate's Linux tarball (docs/specs/linux-install.md). install.sh runs it
# after checking the release; run by hand from an unpacked tarball it installs that tarball:
#
#   sh install-release.sh --node <unpacked Node folder> --node-sha256 <its pinned sha256> [--allow-downgrade]
#
# Everything goes under your home folder, nothing needs root. Running it again changes only what
# differs from this release (every file is compared, not a version number), and an update that
# fails leaves the old install as it was. A release older than the installed one is refused unless
# --allow-downgrade is given. It says what it did, and never changes a system setting.
set -eu

NODE_DIR=''
NODE_SHA=''
ALLOW_DOWNGRADE=''
while [ $# -gt 0 ]; do
  case "$1" in
    --node) NODE_DIR="${2:-}"; shift 2 ;;
    --node-sha256) NODE_SHA="${2:-}"; shift 2 ;;
    --allow-downgrade) ALLOW_DOWNGRADE=yes; shift ;;
    *) echo "usage: install-release.sh --node <folder> --node-sha256 <sha256> [--allow-downgrade]" >&2; exit 2 ;;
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
# what a release replaces as a whole: files of the program, then the two folders
PROGRAM_FILES="gameslate.mjs quickjs.wasm webp_enc.wasm webp_enc.LICENSE THIRD_PARTY_LICENSES.txt LICENSE THIRD_PARTY_NOTICES.md"
PROGRAM_FOLDERS="web plugins"
# set while a started service still runs what it started with: removed only by a restart that worked
RESTART_MARK="$DATA/.restart-needed"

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
# every file and link under a folder with its sha256, in one order: equal text, equal contents
tree_digest() {
  (
    cd "$1" &&
      find . ! -type d | LC_ALL=C sort | while IFS= read -r name; do
        printf '%s  %s\n' "$(sha256_of "$name")" "$name"
      done
  )
}
same_tree() { [ -d "$2" ] && [ "$(tree_digest "$1")" = "$(tree_digest "$2")" ]; }
service_active() { systemctl --user is-active --quiet "$SERVICE"; }

valid_version() {
  case "$1" in
    '' | *[!0-9.]* | .* | *. | *..*) return 1 ;;
  esac
  [ "$(echo "$1" | tr -cd . | wc -c | tr -d ' ')" = 2 ]
}
# is_older A B: release number A is lower than B, compared as numbers (1.9.0 is older than 1.10.0)
is_older() {
  rest_a="$1"
  rest_b="$2"
  for _ in 1 2 3; do
    part_a="${rest_a%%.*}"
    part_b="${rest_b%%.*}"
    [ "$part_a" -lt "$part_b" ] && return 0
    [ "$part_a" -gt "$part_b" ] && return 1
    rest_a="${rest_a#*.}"
    rest_b="${rest_b#*.}"
  done
  return 1
}

# put_file <source> <destination> [mode]: copied beside it and renamed over it, so a link at the
# destination is replaced and never written through
put_file() {
  if [ -d "$2" ] && [ ! -L "$2" ]; then die "$2 is a folder: move it away and run this again."; fi
  put_tmp="$(dirname "$2")/.$(basename "$2").new-$$"
  { cp "$1" "$put_tmp" && { [ -z "${3:-}" ] || chmod "$3" "$put_tmp"; } && mv -f "$put_tmp" "$2"; } || { rm -f "$put_tmp"; die "couldn't write $2."; }
}

# The release's unit has the gaming PC's own lines between two markers: they keep the network
# switch on, which a desktop's player turns on and off themselves (docs/specs/linux-install.md,
# LINUXINSTALL-26). A desktop's unit is the same file without them.
desktop_unit() {
  skipping=''
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      '# gaming-pc-only: begin'*) skipping=yes ;;
      '# gaming-pc-only: end'*) skipping='' ;;
      *) [ -n "$skipping" ] || printf '%s\n' "$line" ;;
    esac
  done < "$1"
}

# --- before anything is touched: the user manager answers, and this isn't a downgrade by accident ----
systemctl --user show-environment > /dev/null 2>&1 ||
  die "systemd's user manager didn't answer. Log in at the computer (or with 'loginctl enable-linger') and run this again. Nothing was changed."
valid_version "$VERSION" || die "this folder isn't a GameSlate release (its name is $(basename "$HERE"))."
INSTALLED="$(cat "$DATA/.gameslate-version" 2> /dev/null || true)"
if valid_version "$INSTALLED" && is_older "$VERSION" "$INSTALLED"; then
  [ -n "$ALLOW_DOWNGRADE" ] ||
    die "GameSlate $INSTALLED is installed, and this release, $VERSION, is older. Nothing was changed. To go back to it anyway, run this again with GAMESLATE_VERSION=$VERSION set."
  echo "Going back from GameSlate $INSTALLED to $VERSION, as you asked."
fi

umask 077
echo "Installing GameSlate $VERSION into $DATA"

# --- the folders, including the three the service's sandbox needs to exist before it starts ----------
for dir in "$DATA" "$DATA/installed" "$DATA/local-assets" "$DATA/downloads" "$BIN" "$UNIT_DIR"; do
  if [ -d "$dir" ]; then : ; else mkdir -p "$dir"; did "made $dir"; fi
done

# --- what differs: every file of the program and of Node, compared with this release ------------------
program_ok() {
  [ "$(cat "$DATA/.gameslate-version" 2> /dev/null || true)" = "$VERSION" ] || return 1
  for item in $PROGRAM_FILES; do same_file "$HERE/$item" "$DATA/$item" || return 1; done
  for item in $PROGRAM_FOLDERS; do same_tree "$HERE/$item" "$DATA/$item" || return 1; done
}
node_ok() {
  [ -x "$DATA/node/bin/node" ] &&
    [ "$(cat "$DATA/node/.gameslate-node-sha256" 2> /dev/null || true)" = "$NODE_SHA" ] &&
    [ "$(sha256_of "$DATA/node/bin/node")" = "$(sha256_of "$NODE_DIR/bin/node")" ]
}
NEW_PROGRAM=''
NEW_NODE=''
program_ok || NEW_PROGRAM=yes
node_ok || NEW_NODE=yes

# --- the program and Node: copied beside the old, then swapped in, and the old put back if it fails ----
if [ -n "$NEW_PROGRAM$NEW_NODE" ]; then
  NEW="$DATA/.new-$$"
  OLD="$DATA/.old-$$"
  clear_stage() {
    chmod -R u+rwX "$NEW" "$OLD" 2> /dev/null || true
    rm -rf "$NEW" "$OLD"
  }
  clear_stage
  mkdir "$NEW" "$OLD"
  ITEMS=''
  if [ -n "$NEW_PROGRAM" ]; then
    for item in $PROGRAM_FILES $PROGRAM_FOLDERS; do
      cp -R "$HERE/$item" "$NEW/$item" || { clear_stage; die "couldn't copy $item into $DATA (is the disk full?). Nothing was changed."; }
      ITEMS="$ITEMS $item"
    done
  fi
  if [ -n "$NEW_NODE" ]; then
    { cp -R "$NODE_DIR" "$NEW/node" && echo "$NODE_SHA" > "$NEW/node/.gameslate-node-sha256"; } ||
      { clear_stage; die "couldn't copy Node into $DATA (is the disk full?). Nothing was changed."; }
    ITEMS="$ITEMS node"
  fi
  # the copy is the player's own to replace later, whatever modes the tarball held (a folder at
  # 0555 would stop the next update from removing it)
  chmod -R u+rwX "$NEW" || { clear_stage; die "couldn't set the modes of the new files. Nothing was changed."; }

  # the new files are all in place beside the old: only now does it stop the service
  STOPPED=''
  if service_active; then
    systemctl --user stop "$SERVICE" || { clear_stage; die "couldn't stop GameSlate to replace it. Nothing was changed."; }
    STOPPED=yes
    did "stopped GameSlate to replace it"
  fi

  # swap: the old of each item goes aside, the new goes in; the version record is out first and in
  # last, so a swap that stopped half way is never taken for a finished install. Not interrupted.
  trap '' INT TERM HUP
  MOVED=''
  swap_failed() {
    echo "GameSlate install: couldn't $1. Putting the old install back." >&2
    for item in $MOVED; do
      rm -rf "${DATA:?}/$item"
      if [ -e "$OLD/$item" ]; then mv "$OLD/$item" "$DATA/$item" || echo "GameSlate install: couldn't put back $item: it is in $OLD." >&2; fi
    done
    if [ -e "$OLD/.gameslate-version" ]; then mv "$OLD/.gameslate-version" "$DATA/.gameslate-version" || true; fi
    if [ -n "$STOPPED" ]; then systemctl --user start "$SERVICE" || true; fi
    if [ -z "$(ls -A "$OLD" 2> /dev/null || true)" ]; then clear_stage; fi
    die "the update failed ($1), and the old install is put back."
  }
  if [ -n "$NEW_PROGRAM" ] && [ -e "$DATA/.gameslate-version" ]; then
    mv "$DATA/.gameslate-version" "$OLD/.gameslate-version" || swap_failed "move the old version record"
  fi
  for item in $ITEMS; do
    if [ -e "$DATA/$item" ] || [ -L "$DATA/$item" ]; then
      mv "$DATA/$item" "$OLD/$item" || swap_failed "move the old $item aside"
    fi
    MOVED="$MOVED $item"
    mv "$NEW/$item" "$DATA/$item" || swap_failed "move the new $item in"
  done
  if [ -n "$NEW_PROGRAM" ]; then
    echo "$VERSION" > "$DATA/.gameslate-version" || swap_failed "write the version record"
  fi
  trap - INT TERM HUP
  clear_stage
  : > "$RESTART_MARK"
  if [ -n "$NEW_PROGRAM" ]; then did "installed GameSlate $VERSION"; else unchanged "GameSlate $VERSION is installed"; fi
  if [ -n "$NEW_NODE" ]; then did "installed Node $("$DATA/node/bin/node" --version), which only GameSlate uses"; else unchanged "Node $("$DATA/node/bin/node" --version) is installed"; fi
else
  unchanged "GameSlate $VERSION is installed"
  unchanged "Node $("$DATA/node/bin/node" --version) is installed"
fi

# --- the command, and the service: each copied beside its place and renamed over it -------------------
if same_file "$HERE/bin/gameslate" "$BIN/gameslate"; then
  unchanged "the gameslate command is in $BIN"
else
  put_file "$HERE/bin/gameslate" "$BIN/gameslate" 755
  did "put the gameslate command in $BIN"
fi

UNIT_NEW="$UNIT_DIR/.gameslate.service.desktop-$$"
desktop_unit "$HERE/gameslate.service" > "$UNIT_NEW"
# fail closed: a unit that still sets the switch, or lost its start line, is not the desktop's unit
if grep -q 'GAMESLATE_NETWORK_ACCESS' "$UNIT_NEW" || ! grep -q '^ExecStart=' "$UNIT_NEW"; then
  rm -f "$UNIT_NEW"
  die "the release's $SERVICE isn't one a desktop can use (its gaming-PC lines are not between their markers)."
fi
if same_file "$UNIT_NEW" "$UNIT_DIR/$SERVICE"; then
  rm -f "$UNIT_NEW"
  unchanged "the $SERVICE user service is set up"
else
  put_file "$UNIT_NEW" "$UNIT_DIR/$SERVICE"
  did "wrote the $SERVICE user service"
  : > "$RESTART_MARK"
fi

systemctl --user daemon-reload || die "systemd's user manager refused 'daemon-reload'. The files are in place: run this again once it answers, and GameSlate is restarted then."
systemctl --user enable "$SERVICE" > /dev/null 2>&1 || die "couldn't enable $SERVICE: see 'systemctl --user status $SERVICE'. Run this again once that is fixed."
if [ -e "$RESTART_MARK" ] || ! service_active; then
  systemctl --user restart "$SERVICE" || die "couldn't start GameSlate: see 'journalctl --user -u gameslate'. Run this again once that is fixed: it will start it."
  rm -f "$RESTART_MARK"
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

# --- last: the page for setting up this PC ------------------------------------------------------------
# GameSlate's first main device is the first one to open it (PAIRING-59). `install-open` opens the
# PC's own page when there's a screen and no main device yet, or prints the link: the install
# leaves the network switch off, so the PC is normally the first (LINUXINSTALL-26). A GameSlate that
# stopped answering since the status above doesn't fail the whole install.
echo
"$BIN/gameslate" install-open || echo "GameSlate couldn't say whether to open its page: open http://localhost:4310/ on this PC, or the link above."
