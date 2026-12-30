#!/bin/sh
# The installer inside Mabel's Linux tarball (docs/specs/linux-install.md). install.sh runs it
# after checking the release; run by hand from an unpacked tarball it installs that tarball:
#
#   sh install-release.sh --node <unpacked Node folder> --node-sha256 <its pinned sha256> [--allow-downgrade]
#                         [--plugins <plugin ids separated by commas, or none>]
#
# --plugins records the plugins to add at Mabel's first start in plugins-wanted.json (a new
# choice each time it is given). Without it a first install records nothing unless the stub gave
# --plugins-default (all of the release's plugins), and a later run leaves the recorded choice.
#
# Everything goes under your home folder, nothing needs root. Running it again changes only what
# differs from this release (every file is compared, not a version number), and an update that
# fails leaves the old install as it was. A release older than the installed one is refused unless
# --allow-downgrade is given. It says what it did, and never changes a system setting.
set -eu

NODE_DIR=''
NODE_SHA=''
ALLOW_DOWNGRADE=''
PLUGINS=''
PLUGINS_SET=''
PLUGINS_DEFAULT=''
while [ $# -gt 0 ]; do
  case "$1" in
    --node) NODE_DIR="${2:-}"; shift 2 ;;
    --node-sha256) NODE_SHA="${2:-}"; shift 2 ;;
    --allow-downgrade) ALLOW_DOWNGRADE=yes; shift ;;
    --plugins) PLUGINS="${2:-}"; PLUGINS_SET=yes; shift 2 ;;
    --plugins-default) PLUGINS_DEFAULT="${2:-}"; shift 2 ;;
    *) echo "usage: install-release.sh --node <folder> --node-sha256 <sha256> [--allow-downgrade] [--plugins <ids separated by commas, or none>]" >&2; exit 2 ;;
  esac
done

die() {
  echo "Mabel install: $*" >&2
  exit 1
}

# comma_space <a,b,c>: the list as it is said aloud, "a, b, c"
comma_space() {
  said=''
  said_rest="$1,"
  while [ -n "$said_rest" ]; do
    said="${said:+$said, }${said_rest%%,*}"
    said_rest="${said_rest#*,}"
  done
  echo "$said"
}

# check_plugin_list <list>: sets WANT_IDS to the list without repeats, or to the one word none.
# The ids are the daemon's own rule (a lower-case word, digits and dashes): a list it would refuse is never written.
check_plugin_list() {
  [ -n "$1" ] || die "--plugins needs a list of plugin ids separated by commas, or the one word none. Nothing was changed."
  if [ "$1" = none ]; then WANT_IDS=none; return 0; fi
  WANT_IDS=''
  list_rest="$1,"
  while [ -n "$list_rest" ]; do
    list_id="${list_rest%%,*}"
    list_rest="${list_rest#*,}"
    case "$list_id" in
      none) die "'none' can't be listed beside plugin ids: give either a list or none. Nothing was changed." ;;
      '' | -* | *[!a-z0-9-]*) die "'$list_id' isn't a plugin id: they are lower-case letters, digits and dashes, separated by commas, or the one word none. Nothing was changed." ;;
    esac
    case ",$WANT_IDS," in *",$list_id,"*) ;; *) WANT_IDS="${WANT_IDS:+$WANT_IDS,}$list_id" ;; esac
  done
}
WANT_IDS=''
if [ -n "$PLUGINS_SET" ]; then check_plugin_list "$PLUGINS"; PLUGINS="$WANT_IDS"; fi
if [ -n "$PLUGINS_DEFAULT" ]; then check_plugin_list "$PLUGINS_DEFAULT"; PLUGINS_DEFAULT="$WANT_IDS"; fi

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
VERSION="${VERSION#mabel-}"
DATA="$HOME/.local/share/mabel"
BIN="$HOME/.local/bin"
UNIT_DIR="$HOME/.config/systemd/user"
SERVICE=mabel.service
WAIT_SECONDS="${MABEL_WAIT_SECONDS:-60}"
# the daemon reads other programs' memory through /proc: where the kernel says how far it may
YAMA_FILE="${MABEL_YAMA_FILE:-/proc/sys/kernel/yama/ptrace_scope}"
# what a release replaces as a whole: files of the program, then its folder. Never plugins/: the
# release holds none (PLUGINS-72), so an older install keeps the ones in its data folder
PROGRAM_FILES="gs-steam-entry gs-steam-entry.mjs mabel.mjs quickjs.wasm webp_enc.wasm webp_enc.LICENSE THIRD_PARTY_LICENSES.txt LICENSE THIRD_PARTY_NOTICES.md"
PROGRAM_FOLDERS="web"
# set while a started service still runs what it started with: removed only by a restart that worked
RESTART_MARK="$DATA/.restart-needed"
# the new files made ready beside the old (NEW), the old kept until the restart works (OLD), and
# the command and the unit made ready beside their places: every one of them is removed on the way
# out, whatever the way (a failure, or Ctrl-C before the swap)
NEW="$DATA/.new-$$"
OLD="$DATA/.old-$$"
CMD_NEW="$BIN/.mabel.new-$$"
UNIT_NEW="$UNIT_DIR/.$SERVICE.new-$$"
# the console launchers in the download's bin/ (LINUXINSTALL-42): what the install put in $BIN, and the
# record of its sha256s that tells the player's own changes from an older release's copy (LINUXINSTALL-44)
LAUNCHER_RECORD="$DATA/launchers.sha256"
LAUNCHER_RECORD_NEW="$DATA/.new-launchers-$$"
LAUNCH_PUT=''
STATUS=''
WANTED_NEW=''
UNIT_CHECK=''
KEEP_OLD=''
# set from just before the service is stopped until the new install has answered: an end in between
# (a closed terminal, a failed write) puts the old install back instead of leaving it half swapped
SWAP_OPEN=''
clear_stage() {
  chmod -R u+rwX "$NEW" "$OLD" 2> /dev/null || true
  rm -rf "$NEW" "$OLD"
}
leave() {
  set +e
  if [ -n "$SWAP_OPEN" ]; then
    back_out
    echo "Mabel install: it ended before it was done. $BACK_NOTE" >&2
  fi
  rm -f "$CMD_NEW" "$UNIT_NEW" "$UNIT_CHECK" "$WANTED_NEW" "$LAUNCHER_RECORD_NEW"
  for left in $LAUNCH_PUT; do rm -f "$BIN/.launcher-$left.new-$$"; done
  [ -z "$STATUS" ] || rm -f "$STATUS"
  chmod -R u+rwX "$NEW" 2> /dev/null || true
  rm -rf "$NEW"
  # the old install's files are kept when they couldn't be put back: they are all that is left of it
  if [ -z "$KEEP_OLD" ]; then
    chmod -R u+rwX "$OLD" 2> /dev/null || true
    rm -rf "$OLD"
  fi
}
trap leave EXIT
trap 'exit 1' INT TERM HUP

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
valid_version "$VERSION" || die "this folder isn't a Mabel release (its name is $(basename "$HERE"))."
INSTALLED="$(cat "$DATA/.mabel-version" 2> /dev/null || true)"
if valid_version "$INSTALLED" && is_older "$VERSION" "$INSTALLED"; then
  [ -n "$ALLOW_DOWNGRADE" ] ||
    die "Mabel $INSTALLED is installed, and this release, $VERSION, is older. Nothing was changed. To go back to it anyway, run this again with MABEL_VERSION=$VERSION set."
  echo "Going back from Mabel $INSTALLED to $VERSION, as you asked."
fi
if ! valid_version "$INSTALLED" && [ -e "$DATA/mabel.mjs" ]; then
  echo "Mabel is already installed here with no version record (an install by hand): whether this release, $VERSION, is older can't be told, so it is not checked."
fi

# --- the plugin choice's place, looked at before anything is made (PLUGINS-87, LINUXINSTALL-41) --------
# A folder (or a link to one) can't hold the file, whether or not a choice is given: mv would put the
# new file inside it and the install would say it worked. A link to a file is never replaced by a plain
# file, so a run that would write a choice refuses it; a run with none leaves the link alone.
WANTED="$DATA/plugins-wanted.json"
WANTED_NEW="$DATA/.new-wanted-$$"
# what the daemon keeps of the choice it has read (and of everything else it records)
RECORD="$DATA/installed/installed.json"
CHOICE=''
BY_DEFAULT=''
if [ -n "$PLUGINS_SET" ]; then
  CHOICE="$PLUGINS"
elif [ -n "$PLUGINS_DEFAULT" ] && [ -z "$INSTALLED" ] && [ ! -e "$DATA/mabel.mjs" ] && [ ! -e "$WANTED" ] && [ ! -e "$DATA/installed/installed.json" ]; then
  CHOICE="$PLUGINS_DEFAULT"
  BY_DEFAULT=yes
fi
if [ -d "$WANTED" ]; then die "$WANTED is a folder: move it away and run this again. Nothing was changed."; fi
if [ -n "$CHOICE" ] && [ -L "$WANTED" ]; then die "$WANTED is a link: this install would replace it with a file of its own. Move it away and run this again, or edit the file it points to. Nothing was changed."; fi
if [ -e "$LAUNCHER_RECORD" ] && [ ! -f "$LAUNCHER_RECORD" ]; then die "$LAUNCHER_RECORD is a folder or not a plain file: move it away and run this again. Nothing was changed."; fi

umask 077
echo "Installing Mabel $VERSION into $DATA"

# --- the folders, including the three the service's sandbox needs to exist before it starts ----------
for dir in "$DATA" "$DATA/installed" "$DATA/local-assets" "$DATA/downloads" "$BIN" "$UNIT_DIR"; do
  if [ -d "$dir" ]; then : ; else mkdir -p "$dir" || die "couldn't make $dir (is its parent read-only?). Nothing of Mabel was changed."; did "made $dir"; fi
done

# --- what differs: every file of the program and of Node, compared with this release ------------------
program_ok() {
  [ "$(cat "$DATA/.mabel-version" 2> /dev/null || true)" = "$VERSION" ] || return 1
  for item in $PROGRAM_FILES; do same_file "$HERE/$item" "$DATA/$item" || return 1; done
  for item in $PROGRAM_FOLDERS; do same_tree "$HERE/$item" "$DATA/$item" || return 1; done
}
node_ok() {
  [ -x "$DATA/node/bin/node" ] &&
    [ "$(cat "$DATA/node/.mabel-node-sha256" 2> /dev/null || true)" = "$NODE_SHA" ] &&
    [ "$(sha256_of "$DATA/node/bin/node")" = "$(sha256_of "$NODE_DIR/bin/node")" ]
}
NEW_PROGRAM=''
NEW_NODE=''
program_ok || NEW_PROGRAM=yes
node_ok || NEW_NODE=yes

# what an install that was killed (a power cut, kill -9) left behind: its process no longer runs
remove_stale() {
  for stale in "$@"; do
    [ -e "$stale" ] || continue
    stale_pid="${stale##*-}"
    case "$stale_pid" in
      '' | *[!0-9]*) continue ;;
    esac
    if kill -0 "$stale_pid" 2> /dev/null; then continue; fi
    # a link is removed, never followed
    [ -L "$stale" ] || chmod -R u+rwX "$stale" 2> /dev/null || true
    rm -rf "$stale"
    echo "  removed $stale, left by an install that was interrupted"
  done
}
# a stale .old-* is not among them: it can be all that is left of the old install, and goes only once
# this run's new install has answered
remove_stale "$DATA"/.new-* "$DATA"/.*.back-* "$DATA"/installed/.*.back-* "$BIN"/.mabel.new-* "$BIN"/.launcher-*.new-* "$BIN"/.mabel.back-* "$BIN"/.*-mabel.back-* "$BIN"/.*-mabel.new.back-* "$UNIT_DIR"/.mabel.service.new-* "$UNIT_DIR"/.mabel.service.desktop-* "$UNIT_DIR"/.mabel.service.back-*

# --- the plugin choice (PLUGINS-05, 27, 86 to 88): made ready here, moved in with the swap ------------
# The daemon reads it once, when it starts. A list or none is written when given; the default (all of
# the release's plugins, marked byDefault) only on a first install: no version record, no program, no
# recorded choice and no installed.json of a daemon that has run (it holds what the player removed).
# A run with no option leaves what is recorded: it never writes "all" over a choice.
if [ -n "$CHOICE" ]; then
  INSTALL_ID="$("$NODE_DIR/bin/node" -e 'console.log(require("node:crypto").randomBytes(12).toString("hex"))' 2> /dev/null)" || INSTALL_ID=''
  [ "${#INSTALL_ID}" = 24 ] || die "couldn't make a random number for the plugin choice. Nothing was changed."
  QUOTED=''
  if [ "$CHOICE" != none ]; then
    choice_rest="$CHOICE,"
    while [ -n "$choice_rest" ]; do
      QUOTED="${QUOTED:+$QUOTED, }\"${choice_rest%%,*}\""
      choice_rest="${choice_rest#*,}"
    done
  fi
  printf '{"installId": "%s", "ids": [%s]%s}\n' "$INSTALL_ID" "$QUOTED" "${BY_DEFAULT:+, \"byDefault\": true}" > "$WANTED_NEW" ||
    die "couldn't write $WANTED (is the disk full?). Nothing was changed."
elif [ -e "$WANTED" ]; then
  unchanged "your plugin choice is kept"
fi

# --- the command and the unit, made ready beside their places before anything is stopped -------------
# ready_file <source> <destination> <the copy made beside it> [mode]
ready_file() {
  if [ -d "$2" ] && [ ! -L "$2" ]; then die "$2 is a folder: move it away and run this again. Nothing was changed."; fi
  { cp "$1" "$3" && { [ -z "${4:-}" ] || chmod "$4" "$3"; }; } || die "couldn't write $2 (is the disk full, or the folder read-only?). Nothing was changed."
}
NEW_CMD=''
if same_file "$HERE/bin/mabel" "$BIN/mabel"; then :; else
  NEW_CMD=yes
  ready_file "$HERE/bin/mabel" "$BIN/mabel" "$CMD_NEW" 755
fi

# --- the console launchers: every other file in the download's bin/, made ready the same way --------
# The list is what the download holds (LINUXINSTALL-42), never a list here. A launcher that differs
# from the release's is replaced only while it is what the install recorded (LINUXINSTALL-44); any
# other is the player's: it stays, and the release's copy is put beside it as <name>.new.
LAUNCHERS=''
LAUNCH_KEPT=''
LAUNCH_SKIPPED=''
# the kept ones whose <name>.new this run left as it was, and those whose <name>.new is this release's copy
LAUNCH_NEW_LEFT=''
LAUNCH_NEW_OURS=''
# launcher_recorded <name>: the sha256 the install recorded for it, or nothing
launcher_recorded() {
  [ -f "$LAUNCHER_RECORD" ] || return 0
  while read -r rec_sha rec_name; do
    if [ "$rec_name" = "$1" ]; then echo "$rec_sha"; return 0; fi
  done < "$LAUNCHER_RECORD"
  return 0
}
for src in "$HERE"/bin/*; do
  [ -f "$src" ] || continue
  name="${src##*/}"
  [ "$name" != "$(basename "$BIN/mabel")" ] || continue
  LAUNCHERS="$LAUNCHERS $name"
  # a link, a folder or any other non-plain file is never written through or beside (LINUXINSTALL-47)
  if [ -L "$BIN/$name" ] || { [ -e "$BIN/$name" ] && [ ! -f "$BIN/$name" ]; }; then
    LAUNCH_SKIPPED="$LAUNCH_SKIPPED $name"
    continue
  fi
  if same_file "$src" "$BIN/$name"; then
    # equal but not startable (mode 644): made executable in place, which changes no content
    if [ ! -x "$BIN/$name" ]; then
      chmod 755 "$BIN/$name" || die "couldn't make $BIN/$name executable. Nothing of Mabel was changed."
      did "made $name in $BIN executable"
    fi
    continue
  fi
  put="$name"
  if [ -e "$BIN/$name" ]; then
    recorded="$(launcher_recorded "$name")"
    if [ -n "$recorded" ] && [ "$(sha256_of "$BIN/$name")" = "$recorded" ]; then :; else
      LAUNCH_KEPT="$LAUNCH_KEPT $name"
      put="$name.new"
      # the copy beside it is replaced only while it is a plain file this install wrote (LINUXINSTALL-49)
      if [ -L "$BIN/$put" ] || { [ -e "$BIN/$put" ] && [ ! -f "$BIN/$put" ]; }; then
        LAUNCH_NEW_LEFT="$LAUNCH_NEW_LEFT $name"
        continue
      fi
      if [ -e "$BIN/$put" ]; then
        if same_file "$src" "$BIN/$put"; then
          LAUNCH_NEW_OURS="$LAUNCH_NEW_OURS $name"
          continue
        fi
        recorded_new="$(launcher_recorded "$put")"
        if [ -n "$recorded_new" ] && [ "$(sha256_of "$BIN/$put")" = "$recorded_new" ]; then :; else
          LAUNCH_NEW_LEFT="$LAUNCH_NEW_LEFT $name"
          continue
        fi
      fi
      LAUNCH_NEW_OURS="$LAUNCH_NEW_OURS $name"
    fi
  fi
  LAUNCH_PUT="$LAUNCH_PUT $put"
  ready_file "$src" "$BIN/$put" "$BIN/.launcher-$put.new-$$" 755
done
# the record after this run: the old lines of launchers this release no longer holds or the player
# kept, and a line for each the release's copy is (or is now) in its place
make_launcher_record() {
  if [ -f "$LAUNCHER_RECORD" ]; then
    while read -r rec_sha rec_name; do
      # a <name>.new of a launcher the release holds is decided below
      case "$rec_name" in *.new) [ ! -f "$HERE/bin/${rec_name%.new}" ] || continue ;; esac
      [ -f "$HERE/bin/$rec_name" ] || printf '%s  %s\n' "$rec_sha" "$rec_name"
    done < "$LAUNCHER_RECORD"
  fi
  for name in $LAUNCHERS; do
    # the copy beside it: this release's when this or an earlier run wrote it, else the line the record
    # had while the file is still there
    if case " $LAUNCH_NEW_OURS " in *" $name "*) true ;; *) false ;; esac; then
      printf '%s  %s\n' "$(sha256_of "$HERE/bin/$name")" "$name.new"
    elif [ -f "$BIN/$name.new" ] && [ ! -L "$BIN/$name.new" ]; then
      recorded="$(launcher_recorded "$name.new")"
      [ -z "$recorded" ] || printf '%s  %s\n' "$recorded" "$name.new"
    fi
    case " $LAUNCH_SKIPPED " in *" $name "*) continue ;; esac
    if same_file "$HERE/bin/$name" "$BIN/$name" || case " $LAUNCH_PUT " in *" $name "*) true ;; *) false ;; esac; then
      printf '%s  %s\n' "$(sha256_of "$HERE/bin/$name")" "$name"
    else
      recorded="$(launcher_recorded "$name")"
      [ -z "$recorded" ] || printf '%s  %s\n' "$recorded" "$name"
    fi
  done
}
NEW_RECORD=''
make_launcher_record > "$LAUNCHER_RECORD_NEW" || die "couldn't write the record of the console launchers (is the disk full?). Nothing was changed."
# an empty record replaces a full one (every launcher left alone: LINUXINSTALL-51), but none is made where there was none
if { [ -s "$LAUNCHER_RECORD_NEW" ] || [ -s "$LAUNCHER_RECORD" ]; } && ! same_file "$LAUNCHER_RECORD_NEW" "$LAUNCHER_RECORD"; then NEW_RECORD=yes; else rm -f "$LAUNCHER_RECORD_NEW"; fi

# the desktop's unit is made and checked in the data folder, and only a unit that differs is made ready
# beside its place, so a run with nothing to change writes nothing in the unit's folder
UNIT_CHECK="$DATA/.new-unit-$$"
{ desktop_unit "$HERE/mabel.service" > "$UNIT_CHECK"; } || die "couldn't write the $SERVICE (is the disk full?). Nothing was changed."
# a unit cut short by a full disk is not the unit: the file is read back against what was made
[ "$(desktop_unit "$HERE/mabel.service")" = "$(cat "$UNIT_CHECK")" ] || die "couldn't write all of the $SERVICE (is the disk full?). Nothing was changed."
# fail closed: a unit that still sets the switch, or lost its start line, is not the desktop's unit
if grep -q 'MABEL_NETWORK_ACCESS' "$UNIT_CHECK" || ! grep -q '^ExecStart=' "$UNIT_CHECK"; then
  die "the release's $SERVICE isn't one a desktop can use (its gaming-PC lines are not between their markers)."
fi
NEW_UNIT=''
if same_file "$UNIT_CHECK" "$UNIT_DIR/$SERVICE"; then :; else
  NEW_UNIT=yes
  ready_file "$UNIT_CHECK" "$UNIT_DIR/$SERVICE" "$UNIT_NEW"
fi
rm -f "$UNIT_CHECK"

# --- the program and Node: copied beside the old, then swapped in, and the old put back if it fails ----
STOPPED=''
WAS_ACTIVE=''
MOVED=''
RECORD_OUT=''
CMD_SWAPPED=''
UNIT_SWAPPED=''
LAUNCH_SWAPPED=''
RECORD_SWAPPED=''
WANTED_SWAPPED=''
MARK_MADE=''

# restore_file <saved copy> <its place> [mode]: none saved means there was none before
restore_file() {
  # the copy made beside the place has a hidden name only this installer uses (LINUXINSTALL-48): a
  # player's own <name>.back-<number> is never taken for it
  restore_tmp="${2%/*}/.${2##*/}.back-$$"
  if [ -e "$1" ]; then
    { cp "$1" "$restore_tmp" && mv -f "$restore_tmp" "$2" && { [ -z "${3:-}" ] || chmod "$3" "$2"; }; } || { rm -f "$restore_tmp"; return 1; }
  else
    rm -f "$2"
  fi
}
# put the old of everything this run swapped back; fails when something stayed in $OLD
put_back() {
  put_rc=0
  for item in $MOVED; do
    rm -rf "${DATA:?}/$item"
    if [ -e "$OLD/$item" ]; then
      mv "$OLD/$item" "$DATA/$item" || { echo "Mabel install: couldn't put back $item: it is in $OLD." >&2; put_rc=1; }
    fi
  done
  if [ -n "$RECORD_OUT" ]; then
    rm -f "$DATA/.mabel-version"
    if [ -e "$OLD/.mabel-version" ]; then mv "$OLD/.mabel-version" "$DATA/.mabel-version" || put_rc=1; fi
  fi
  if [ -n "$CMD_SWAPPED" ]; then restore_file "$OLD/command" "$BIN/mabel" 755 || put_rc=1; fi
  for put in $LAUNCH_SWAPPED; do restore_file "$OLD/launchers/$put" "$BIN/$put" 755 || put_rc=1; done
  if [ -n "$RECORD_SWAPPED" ]; then restore_file "$OLD/launchers.sha256" "$LAUNCHER_RECORD" || put_rc=1; fi
  if [ -n "$UNIT_SWAPPED" ]; then restore_file "$OLD/unit" "$UNIT_DIR/$SERVICE" || put_rc=1; fi
  # the old choice back (or none, for a first install), and the restart mark this run made: the old
  # install it puts back has nothing to be restarted for
  if [ -n "$WANTED_SWAPPED" ]; then restore_file "$OLD/wanted" "$WANTED" || put_rc=1; restore_file "$OLD/record" "$RECORD" || put_rc=1; fi
  if [ -n "$MARK_MADE" ]; then rm -f "$RESTART_MARK"; fi
  return "$put_rc"
}
# back_out: the old install of what this run swapped put back, and the service started again if this
# run took it down; BACK_NOTE says which of those happened (the last line is only as true as that)
BACK_NOTE=''
back_out() {
  SWAP_OPEN=''
  trap '' INT TERM HUP PIPE QUIT
  if ! put_back; then
    KEEP_OLD=yes
    BACK_NOTE="The old install could NOT be fully put back: what is left of it is in $OLD.${STOPPED:+ Mabel is STOPPED.}"
    return 1
  fi
  [ -z "$UNIT_SWAPPED" ] || systemctl --user daemon-reload || true
  back_tail=''
  if [ -n "$STOPPED" ]; then
    if systemctl --user restart "$SERVICE"; then
      rm -f "$RESTART_MARK"
      back_tail=" Mabel is running again, as it was."
    else
      back_tail=" Mabel is STOPPED: the old one wouldn't start either, see 'journalctl --user -u mabel'."
    fi
  fi
  BACK_NOTE="The old install is put back.$back_tail"
}
# back_to_old <what went wrong>: back_out, then the run ends
back_to_old() {
  echo "Mabel install: $1. Putting the old install back." >&2
  back_out || die "$1. $BACK_NOTE"
  clear_stage
  die "$1. $BACK_NOTE"
}
swap_failed() { back_to_old "couldn't $1"; }
# keep_old_note: when this run's .old-<pid> holds anything it is kept, and `kept` says where
keep_old_note() {
  kept=''
  for held in "$OLD"/* "$OLD"/.[!.]*; do
    if [ -e "$held" ]; then
      KEEP_OLD=yes
      kept=" The old install is kept in $OLD."
      break
    fi
  done
}

if [ -n "$NEW_PROGRAM$NEW_NODE$NEW_CMD$NEW_UNIT$CHOICE$LAUNCH_PUT$NEW_RECORD" ]; then
  clear_stage
  mkdir "$NEW" "$OLD"
  ITEMS=''
  if [ -n "$NEW_PROGRAM" ]; then
    for item in $PROGRAM_FILES $PROGRAM_FOLDERS; do
      cp -R "$HERE/$item" "$NEW/$item" || die "couldn't copy $item into $DATA (is the disk full?). Nothing was changed."
      ITEMS="$ITEMS $item"
    done
  fi
  if [ -n "$NEW_NODE" ]; then
    { cp -R "$NODE_DIR" "$NEW/node" && echo "$NODE_SHA" > "$NEW/node/.mabel-node-sha256"; } ||
      die "couldn't copy Node into $DATA (is the disk full?). Nothing was changed."
    ITEMS="$ITEMS node"
  fi
  # the copy is the player's own to replace later, whatever modes the tarball held (a folder at
  # 0555 would stop the next update from removing it)
  chmod -R u+rwX "$NEW" || die "couldn't set the modes of the new files. Nothing was changed."
  # what the command and the unit were, kept until the restart works
  if [ -n "$NEW_CMD" ] && [ -e "$BIN/mabel" ]; then cp "$BIN/mabel" "$OLD/command" || die "couldn't keep the old mabel command (is the disk full?). Nothing was changed."; fi
  if [ -n "$NEW_UNIT" ] && [ -e "$UNIT_DIR/$SERVICE" ]; then cp "$UNIT_DIR/$SERVICE" "$OLD/unit" || die "couldn't keep the old $SERVICE (is the disk full?). Nothing was changed."; fi
  if [ -n "$CHOICE" ] && [ -e "$WANTED" ]; then cp "$WANTED" "$OLD/wanted" || die "couldn't keep the old plugin choice (is the disk full?). Nothing was changed."; fi
  # the launchers this run replaces and their record, kept like the command until the restart works
  # (its folder only when there is something to keep: an empty one would say an old install is kept)
  for put in $LAUNCH_PUT; do
    if [ -e "$BIN/$put" ]; then mkdir -p "$OLD/launchers" && cp "$BIN/$put" "$OLD/launchers/$put" || die "couldn't keep the old $put (is the disk full?). Nothing was changed."; fi
  done
  if [ -n "$NEW_RECORD" ] && [ -f "$LAUNCHER_RECORD" ]; then cp "$LAUNCHER_RECORD" "$OLD/launchers.sha256" || die "couldn't keep the old record of the console launchers (is the disk full?). Nothing was changed."; fi
  # what the daemon recorded of the choice goes with it (LINUXINSTALL-40): the new daemon reads the new
  # file into installed.json, and an old file put back beside that record would be read as another choice
  if [ -n "$CHOICE" ] && [ -f "$RECORD" ]; then cp "$RECORD" "$OLD/record" || die "couldn't keep the old plugin record (is the disk full?). Nothing was changed."; fi

  # everything is in place beside the old: only now does it stop the service. Not interrupted from
  # here: not until the new install has answered, or the old one is back (the stop may be what a
  # Ctrl-C would cut, leaving it stopped), and the end of the run puts the old one back.
  trap '' INT TERM HUP PIPE QUIT
  SWAP_OPEN=yes
  if service_active; then WAS_ACTIVE=yes; fi
  if [ -n "$NEW_PROGRAM$NEW_NODE" ] && [ -n "$WAS_ACTIVE" ]; then
    # a stop that ends with an error may still have taken the service down: then it is this run's to start again
    systemctl --user stop "$SERVICE" || { if ! service_active; then STOPPED=yes; fi; back_to_old "couldn't stop Mabel to replace it"; }
    STOPPED=yes
    did "stopped Mabel to replace it"
  fi

  # swap: the old of each item goes aside, the new goes in; the version record is out first and in
  # last, so a swap that stopped half way is never taken for a finished install
  if [ -n "$NEW_PROGRAM" ]; then
    if [ -e "$DATA/.mabel-version" ]; then
      mv "$DATA/.mabel-version" "$OLD/.mabel-version" || swap_failed "move the old version record"
    fi
    RECORD_OUT=yes
  fi
  for item in $ITEMS; do
    if [ -e "$DATA/$item" ] || [ -L "$DATA/$item" ]; then
      mv "$DATA/$item" "$OLD/$item" || swap_failed "move the old $item aside"
    fi
    MOVED="$MOVED $item"
    mv "$NEW/$item" "$DATA/$item" || swap_failed "move the new $item in"
  done
  if [ -n "$NEW_PROGRAM" ]; then
    echo "$VERSION" > "$DATA/.mabel-version" || swap_failed "write the version record"
  fi
  if [ -n "$NEW_CMD" ]; then
    mv -f "$CMD_NEW" "$BIN/mabel" || swap_failed "put the mabel command in place"
    CMD_SWAPPED=yes
  fi
  if [ -n "$NEW_UNIT" ]; then
    mv -f "$UNIT_NEW" "$UNIT_DIR/$SERVICE" || swap_failed "put the $SERVICE user service in place"
    UNIT_SWAPPED=yes
  fi
  for put in $LAUNCH_PUT; do
    LAUNCH_SWAPPED="$LAUNCH_SWAPPED $put"
    mv -f "$BIN/.launcher-$put.new-$$" "$BIN/$put" || swap_failed "put $put in place"
  done
  if [ -n "$NEW_RECORD" ]; then
    RECORD_SWAPPED=yes
    mv -f "$LAUNCHER_RECORD_NEW" "$LAUNCHER_RECORD" || swap_failed "write the record of the console launchers"
  fi
  if [ -n "$CHOICE" ]; then
    WANTED_SWAPPED=yes
    mv -f "$WANTED_NEW" "$WANTED" || swap_failed "put the plugin choice in place"
  fi
  # printf, not `: >`: dash ends the whole script (status 2) on a failed redirect of a special builtin, skipping the || below
  # (the choice is read only as the daemon starts, so it needs the restart too)
  if [ -n "$NEW_PROGRAM$NEW_NODE$NEW_UNIT$CHOICE" ]; then
    [ -e "$RESTART_MARK" ] || MARK_MADE=yes
    printf '' > "$RESTART_MARK" || swap_failed "write the restart mark"
  fi
fi

if [ -n "$NEW_PROGRAM" ]; then did "installed Mabel $VERSION"; else unchanged "Mabel $VERSION is installed"; fi
if [ -n "$NEW_NODE" ]; then did "installed Node $("$DATA/node/bin/node" --version), which only Mabel uses"; else unchanged "Node $("$DATA/node/bin/node" --version) is installed"; fi
if [ -n "$NEW_CMD" ]; then did "put the mabel command in $BIN"; else unchanged "the mabel command is in $BIN"; fi
if [ -n "$LAUNCHERS" ]; then
  if [ -n "$LAUNCH_PUT" ]; then did "put the console launchers in $BIN:$LAUNCH_PUT"; elif [ -z "$LAUNCH_KEPT$LAUNCH_SKIPPED" ]; then unchanged "the console launchers are in $BIN"; fi
  for left in $LAUNCH_SKIPPED; do
    if [ -L "$BIN/$left" ]; then why='a link'; else why='not a plain file'; fi
    echo "  left $left in $BIN: it is $why"
  done
  for kept in $LAUNCH_KEPT; do
    case " $LAUNCH_NEW_LEFT " in
      *" $kept "*) echo "  kept your $kept in $BIN: it isn't the one this installer put there" ;;
      *) echo "  kept your $kept in $BIN: it isn't the one this installer put there. This release's is beside it as $kept.new: compare the two, then delete the .new" ;;
    esac
  done
  for left in $LAUNCH_NEW_LEFT; do
    if [ -L "$BIN/$left.new" ]; then why='a link'; elif [ ! -f "$BIN/$left.new" ]; then why='not a plain file'; else why="not the file this installer wrote (you changed it, or it is yours)"; fi
    echo "  left $left.new in $BIN as it is: it is $why, so this release's $left isn't put beside yours"
  done
fi
if [ -n "$NEW_UNIT" ]; then did "wrote the $SERVICE user service"; else unchanged "the $SERVICE user service is set up"; fi

# --- the service: the old install is kept until it has restarted, and put back if it hasn't -----------
# post_fail <what failed> <what to do>: with the service stopped by this run, the old install goes back
# and starts; otherwise the new files stay, and the next run finishes the job
post_fail() {
  if [ -n "$STOPPED" ]; then back_to_old "$1"; fi
  SWAP_OPEN=''
  # the old install may be the only working copy: kept, and named, like a release that doesn't answer
  keep_old_note
  rm -rf "$NEW"
  die "$1. $2$kept"
}
systemctl --user daemon-reload || post_fail "systemd's user manager refused 'daemon-reload'" "The files are in place: run this again once it answers, and Mabel is restarted then."
systemctl --user enable "$SERVICE" > /dev/null 2>&1 || post_fail "couldn't enable $SERVICE" "See 'systemctl --user status $SERVICE'. Run this again once that is fixed."
# With the service not running, whatever answers on its port isn't it (LINUXINSTALL-38): another program,
# or another Mabel whose "answer" would otherwise be taken for this install's. Only a message: nothing
# is read or sent on the strength of what answers.
PORT="${MABEL_PORT:-4310}"
port_accepts() {
  "$DATA/node/bin/node" -e 'const s = require("node:net").connect({ host: "127.0.0.1", port: Number(process.argv[1]) }); s.setTimeout(2000); s.on("connect", () => process.exit(0)); s.on("error", () => process.exit(1)); s.on("timeout", () => process.exit(1));' "$PORT"
}
if ! service_active && port_accepts; then
  if "$BIN/mabel" status > /dev/null 2>&1; then
    post_fail "Another Mabel is already answering on port $PORT, and it isn't the service this install set up" "Stop that one (or log out and in again), then run this again."
  else
    post_fail "Another program is using port $PORT" "Close it, then run this again: Mabel is started then."
  fi
fi
if [ -e "$RESTART_MARK" ] || ! service_active; then
  # a restart takes a running service down too: with the old one running, it is this run's to start again
  if [ -n "$SWAP_OPEN" ] && [ -n "$WAS_ACTIVE" ]; then STOPPED=yes; fi
  systemctl --user restart "$SERVICE" || post_fail "couldn't start Mabel" "See 'journalctl --user -u mabel'. Run this again once that is fixed: it will start it."
  rm -f "$RESTART_MARK"
  did "started Mabel, and set it to start at every login"
else
  unchanged "Mabel is running"
fi
# said only now: a choice of a run that was put back was never made
if [ -n "$CHOICE" ]; then
  if [ "$CHOICE" = none ]; then
    did "recorded that you want no plugins (add them later in Settings, Plugins)"
  else
    did "recorded the plugins Mabel adds when it starts: $(comma_space "$CHOICE")"
  fi
  # until the release stops holding its plugins (PLUGINS-01) the choice is a record only (PLUGINS-89)
  [ -n "$BY_DEFAULT" ] || echo "  For now Mabel still loads every plugin that came with this release, and nothing already installed is removed."
fi

# --- wait for it, then say where to find it ------------------------------------------------------------
STATUS="$(mktemp "${TMPDIR:-/tmp}/mabel-status.XXXXXX")"
answered=''
waited=0
while [ "$waited" -lt "$WAIT_SECONDS" ]; do
  if "$BIN/mabel" status > "$STATUS" 2>&1; then answered=yes; break; fi
  sleep 1
  waited=$((waited + 1))
done
if [ -z "$answered" ] && [ -n "$SWAP_OPEN" ] && [ -n "$WAS_ACTIVE" ]; then
  # a unit of Type=simple is "started" once its process is: a release that crashes at start passes
  # the restart, and only this tells. A run that replaced a working install does not keep it.
  STOPPED=yes
  back_to_old "the new Mabel started but didn't answer within $WAIT_SECONDS seconds"
fi
SWAP_OPEN=''
trap 'exit 1' INT TERM HUP
if [ -z "$answered" ]; then
  # the old install may be the only working copy (a run killed half way leaves the service off, so
  # the next run is this case): it is kept, with whatever older ones are, until a release has answered
  keep_old_note
  echo "Mabel was installed but didn't answer within $WAIT_SECONDS seconds: see 'journalctl --user -u mabel'.$kept" >&2
  exit 1
fi
clear_stage
remove_stale "$DATA"/.old-*

echo
if [ -n "$DID" ]; then echo "Mabel $VERSION is installed and running."; else echo "Nothing to change: Mabel $VERSION was already installed and is running."; fi
echo
cat "$STATUS"
echo
"$DATA/node/bin/node" "$HERE/print-address.mjs" < "$STATUS" || echo "(couldn't draw the QR code: use the address above)"

case ":$PATH:" in
  *":$BIN:"*) ;;
  *) echo "Note: $BIN isn't on this shell's PATH yet, so type $BIN/mabel (a new login usually adds it on Debian and Ubuntu)." ;;
esac

# --- the one thing the player may need to know -------------------------------------------------------
ptrace_scope="$(cat "$YAMA_FILE" 2> /dev/null || echo 0)"
case "$ptrace_scope" in
  0 | '' | *[!0-9]*) ;;
  *)
    echo
    echo "Note: this computer's kernel.yama.ptrace_scope is $ptrace_scope (Debian and Ubuntu set it to 1)."
    echo "Mabel can then read only games it started itself: launch a game as"
    echo "  mabel run -- <the game's command>"
    echo "(or through a Steam launch option that does), not one that is already running."
    echo "This installer leaves that setting alone."
    ;;
esac

# --- how to start a console game (LINUXINSTALL-45) --------------------------------------------------
if [ -n "$LAUNCHERS" ]; then
  manual_url="https://github.com/mabelguide/mabelguide/blob/v$VERSION/docs/install-linux-manual.md"
  # an example only when its launcher is the release's own copy in place and the program it runs
  # (the path after "run --" in it) is there: otherwise it would end with 127 and nothing on the screen
  example=''
  for name in $LAUNCHERS; do
    { same_file "$HERE/bin/$name" "$BIN/$name" && [ ! -L "$BIN/$name" ] && [ -x "$BIN/$name" ]; } || continue
    program=''
    while IFS= read -r launcher_line || [ -n "$launcher_line" ]; do
      case "$launcher_line" in
        *' run -- /'*)
          program="${launcher_line#*' run -- '}"
          program="${program%% *}"
          break
          ;;
      esac
    done < "$BIN/$name"
    { [ -n "$program" ] && [ -x "$program" ]; } || continue
    example="$BIN/$name"
    break
  done
  echo
  if [ -n "$example" ]; then
    echo "To start a console game, run its launcher with the game, such as $example <game>. Step 5 of $manual_url says which launcher each console uses."
  else
    echo "To start a console game, its launcher in $BIN needs the program it starts: ChimeraOS's own launcher for the console (N64, PS1, GameCube or Dreamcast), RPCS3's AppImage for PS3, EmuDeck's Xenia for Xbox 360. Step 5 of $manual_url says which."
  fi
fi

# --- the entry in Steam (docs/specs/steam-entry.md, STEAMENTRY-07): asked for, never needed ------------
# Ctrl-C at the question ends the question, not the install (a trap, not "", which the child would keep)
trap : INT
"$DATA/gs-steam-entry" offer || echo "Mabel wasn't offered to Steam. It works without it."
trap 'exit 1' INT TERM HUP

# --- last: the page for setting up this PC ------------------------------------------------------------
# Mabel's first primary device is the first one to open it (PAIRING-59). `install-open` opens the
# PC's own page when there's a screen and no primary device yet, or prints the link: the install
# leaves the network switch off, so the PC is normally the first (LINUXINSTALL-26). A Mabel that
# stopped answering since the status above doesn't fail the whole install.
echo
"$BIN/mabel" install-open || echo "Mabel couldn't say whether to open its page: open http://localhost:4310/ on this PC, or the link above."
