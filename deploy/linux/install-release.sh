#!/bin/sh
# The installer inside Mabel's Linux tarball (docs/specs/linux-install.md). install.sh runs it
# after checking the release; run by hand from an unpacked tarball it installs that tarball:
#
#   sh install-release.sh --node <unpacked Node folder> --node-sha256 <its pinned sha256> [--allow-downgrade]
#                         [--plugins <plugin ids separated by commas, or none>] [--no-updates] [--update]
#
# --update is how Mabel's own updater runs it: nothing is asked or opened, it ends once the new Mabel
# answers, and its exit code says how it went (LINUXINSTALL-57). An older release's updater runs a newer
# release's copy of this file, so that call and those codes never change.
#
# --recover, alone, puts the old install back after a run that was stopped half-way (LINUXINSTALL-54):
# the copy a run leaves in ~/.local/share/mabel/.swap while its swap is open is run with it.
#
# --plugins records the plugins to add at Mabel's first start in plugins-wanted.json (a new
# choice each time it is given). Without it a first install records nothing unless the stub gave
# --plugins-default (all of the release's plugins), and a later run leaves the recorded choice.
#
# --no-updates: automatic updates start off, for Mabel and its plugins (LINUXINSTALL-73).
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
UPDATE=''
NO_UPDATES=''
RECOVER=''
while [ $# -gt 0 ]; do
  case "$1" in
    --node) NODE_DIR="${2:-}"; shift 2 ;;
    --node-sha256) NODE_SHA="${2:-}"; shift 2 ;;
    --allow-downgrade) ALLOW_DOWNGRADE=yes; shift ;;
    --plugins) PLUGINS="${2:-}"; PLUGINS_SET=yes; shift 2 ;;
    --plugins-default) PLUGINS_DEFAULT="${2:-}"; shift 2 ;;
    --no-updates) NO_UPDATES=yes; shift ;;
    --update) UPDATE=yes; shift ;;
    --recover) RECOVER=yes; shift ;;
    *) echo "usage: install-release.sh --node <folder> --node-sha256 <sha256> [--allow-downgrade] [--plugins <ids separated by commas, or none>] [--no-updates] [--update]" >&2; exit 2 ;;
  esac
done

# what a failed run ends with: 1, but for the updater and a recovery, which act on which it was
# (LINUXINSTALL-57). SILENT: the files are right, and no Mabel answers
ENDS_UNCHANGED=1
ENDS_PUT_BACK=1
ENDS_HALF=1
ENDS_BUSY=1
ENDS_SILENT=1
ENDS_FELL=1
ENDS_SLOW=1
if [ -n "$UPDATE$RECOVER" ]; then
  ENDS_UNCHANGED=10
  ENDS_PUT_BACK=11
  ENDS_HALF=12
  ENDS_BUSY=13
  ENDS_SILENT=14
  ENDS_FELL=15
  ENDS_SLOW=16
fi
FAIL_CODE="$ENDS_UNCHANGED"
die() {
  echo "Mabel install: $*" >&2
  exit "$FAIL_CODE"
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

if [ -z "$RECOVER" ]; then
  [ -n "$NODE_DIR" ] && [ -x "$NODE_DIR/bin/node" ] || die "--node must name an unpacked Node folder."
  case "$NODE_SHA" in
    '' | *[!0-9a-f]*) die "--node-sha256 must be Node's sha256." ;;
  esac
fi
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
# what installs an update Mabel asked for (LINUXINSTALL-66 to 70): the first is started by the second
UPDATE_UNITS="mabel-update.service mabel-update.path"
# Mabel loads every plugin before it answers, a minute's work on a slow PC: a slow start is no failed one
WAIT_SECONDS="${MABEL_WAIT_SECONDS:-180}"
UPTIME_FILE="${MABEL_UPTIME_FILE:-/proc/uptime}"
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
# what an open swap changes, written before its first move, beside a copy of this installer (LINUXINSTALL-54)
SWAP="$DATA/.swap"
MARK="$SWAP/mark"
LOCK="$DATA/.install-lock"
# what a player finds when Mabel itself may not be there to say it (LINUXINSTALL-72)
REPAIR_NOTE="$DATA/HOW-TO-REPAIR-MABEL.txt"
CMD_NEW="$BIN/.mabel.new-$$"
UNIT_NEW="$UNIT_DIR/.$SERVICE.new-$$"
# the console launchers in the download's bin/ (LINUXINSTALL-42): what the install put in $BIN, and the
# record of its sha256s that tells the player's own changes from an older release's copy (LINUXINSTALL-44)
LAUNCHER_RECORD="$DATA/launchers.sha256"
LAUNCHER_RECORD_NEW="$DATA/.new-launchers-$$"
# there: a switch for automatic updates that nobody has set is off (LINUXINSTALL-73). Nothing is read from it
START_OFF="$DATA/updates-start-off"
LAUNCH_PUT=''
STATUS=''
WANTED_NEW=''
UNIT_CHECK=''
KEEP_OLD=''
# set from just before the service is stopped until the new install has answered: an end in between
# (a closed terminal, a failed write) puts the old install back instead of leaving it half swapped
SWAP_OPEN=''
# while a mark names it, the old install's folder is what the next login puts back: it never goes first
clear_stage() {
  chmod -R u+rwX "$NEW" 2> /dev/null || true
  rm -rf "$NEW"
  if [ -n "$KEEP_OLD" ] || [ -f "$MARK" ]; then return 0; fi
  chmod -R u+rwX "$OLD" 2> /dev/null || true
  rm -rf "$OLD"
}
leave() {
  ended=$?
  set +e
  if [ -n "$SWAP_OPEN" ]; then
    back_out
    echo "Mabel install: it ended before it was done. $BACK_NOTE" >&2
  fi
  rm -f "$CMD_NEW" "$UNIT_NEW" "$UNIT_CHECK" "$WANTED_NEW" "$LAUNCHER_RECORD_NEW"
  for unit in $UPDATE_UNITS; do rm -f "$UNIT_DIR/.$unit.new-$$"; done
  for left in $LAUNCH_PUT; do rm -f "$BIN/.launcher-$left.new-$$"; done
  [ -z "$STATUS" ] || rm -f "$STATUS"
  # the old install's files are kept when they couldn't be put back: they are all that is left of it
  clear_stage
  # a run that a full disk or a signal ended says by its code what it left, like any other
  [ "$ended" = 0 ] || exit "$FAIL_CODE"
}
trap leave EXIT
trap 'exit "$FAIL_CODE"' INT TERM HUP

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
# What is started from here doesn't get the lock's descriptor: one that hangs would hold the lock
user_systemctl() { systemctl --user "$@" 9>&-; }
service_active() { user_systemctl is-active --quiet "$SERVICE"; }
# "deactivating" is neither: only these three words say that nothing of it runs
service_stopped() {
  case "$(user_systemctl is-active "$SERVICE" 2> /dev/null)" in
    inactive | failed | unknown) ;;
    *) return 1 ;;
  esac
}
stop_mabel() {
  user_systemctl stop "$SERVICE" || true
  service_stopped
}
# one question to Mabel, which a Mabel that takes it and never answers can't hold up
TRY_SECONDS=10
# the port Mabel's service is set to: a player's own change of it (a drop-in) is no other Mabel
service_port() {
  set_port="$(user_systemctl show -p Environment --value "$SERVICE" 2> /dev/null | tr ' ' '\n' | sed -n 's/^MABEL_PORT=\([0-9][0-9]*\)$/\1/p' | tail -n 1)" || set_port=''
  echo "${set_port:-${MABEL_PORT:-4310}}"
}
mabel_answers() {
  MABEL_PORT="$(service_port)"
  export MABEL_PORT
  if command -v timeout > /dev/null 2>&1; then timeout -k 2 "$TRY_SECONDS" "$BIN/mabel" status 9>&-
  else "$BIN/mabel" status 9>&-; fi > "${STATUS:-/dev/null}" 2>&1
}
# seconds since the PC started: a clock that is set meanwhile moves no deadline
seconds_up() {
  if [ -r "$UPTIME_FILE" ]; then read -r up_for _ < "$UPTIME_FILE"; echo "${up_for%%.*}"
  else date +%s; fi
}
# service_says <property>: nothing when systemd doesn't say
service_says() { user_systemctl show -p "$1" --value "$SERVICE" 2> /dev/null || true; }
# how often systemd has started Mabel again since the last start that was asked for
times_restarted() {
  restarts="$(service_says NRestarts)"
  case "$restarts" in '' | *[!0-9]*) echo 0 ;; *) echo "$restarts" ;; esac
}
# keeps_ending <times restarted before the wait>: one look at whether no Mabel will answer, however long it is
# waited for; ENDING says how. It stays down, or it has ended twice: systemd starts one that ended again 3 s
# later, and one end may be chance. Its auto-restart-queued is an end it has already counted
keeps_ending() {
  ENDING=''
  ended_before=$(($(times_restarted) - $1))
  case "$(service_says ActiveState) $(service_says SubState)" in
    "failed "* | "inactive "*) ENDING="ended, and systemd left it down" ;;
    *" auto-restart") ended_before=$((ended_before + 1)) ;;
  esac
  if [ -z "$ENDING" ] && [ "$ended_before" -ge 2 ]; then ENDING="ended by itself each time it was started"; fi
  [ -n "$ENDING" ]
}
# far more than one round of the wait takes: the question's 12 s, the second between two, and what systemd is asked
ROUND_SECONDS=30
# wait_for_answer: fails when no Mabel answers, with NO_ANSWER saying why, and FELL set when it was not the time.
# A round that took longer than ROUND_SECONDS was a PC that slept: the clock counts that, and Mabel gets it back.
# What is over the limit is given back, not all of it, so that rounds that are only slow still come to an end.
# An end is believed at the second look in a row that says so: for a moment while systemd starts Mabel again, one
# end reads as two, or as left down
wait_for_answer() {
  FELL=''
  NO_ANSWER="didn't answer within $WAIT_SECONDS seconds"
  restarted_before="$(times_restarted)"
  seen_ending=''
  this_round="$(seconds_up)"
  wait_until=$((this_round + WAIT_SECONDS))
  while :; do
    last_round="$this_round"
    this_round="$(seconds_up)"
    slept=$((this_round - last_round - ROUND_SECONDS))
    [ "$slept" -le 0 ] || wait_until=$((wait_until + slept))
    last_try=''
    [ "$this_round" -lt "$wait_until" ] || last_try=yes
    if mabel_answers; then return 0; fi
    if ! keeps_ending "$restarted_before"; then seen_ending=''
    elif [ -z "$seen_ending" ]; then seen_ending=yes
    else
      FELL=yes
      NO_ANSWER="$ENDING"
      return 1
    fi
    # an end first seen at the last question gets its second look too
    [ -z "$last_try" ] || [ -n "$seen_ending" ] || return 1
    sleep 1
  done
}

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

# --- one run at a time (LINUXINSTALL-56) ----------------------------------------------------------------
# The lock is the kernel's, on descriptor 9: it goes when this run ends, however it ends.
busy() {
  FAIL_CODE="$ENDS_BUSY"
  die "another install of Mabel is running. Nothing was changed: run this again once it has ended."
}
take_lock() {
  command -v flock > /dev/null 2>&1 || die "the program 'flock' is missing (your distribution's util-linux package has it). Nothing was changed."
  # tried in a shell of its own first: a failed `exec` redirect would end this one with no message
  (: >> "$LOCK") 2> /dev/null || die "couldn't write $LOCK (is the disk full, or the folder read-only?). Nothing was changed."
  exec 9>> "$LOCK"
  flock -n 9 || busy
}

# --- the swap's mark, and putting the old install back (LINUXINSTALL-54) ---------------------------------
# The mark's first line names the format, the folder the old install is in and the new version. Each line
# after it is one thing the swap changes: <moved|copied> <had|none> <its name in that folder> <its place>.
# "moved": the old one goes aside into the folder. "copied": a copy of it was made there first. "none":
# there was none before. Putting back reads only the mark and what is on the disk, so it comes to the
# same end from any moment of a swap, or of an earlier putting back.
flush() { sync -f "$DATA" "$BIN" "$UNIT_DIR" 2> /dev/null || sync; }
is_there() { [ -e "$1" ] || [ -L "$1" ]; }
had() { if is_there "$1"; then echo had; else echo none; fi; }
plain_file() { [ -f "$1" ] && [ ! -L "$1" ]; }
# put_in <file or folder> <its place>: in its place or not at all, never inside a folder that is there
put_in() { mv -fT "$1" "$2"; }
# was_marked <name>: what the mark says of it, in `was_there`: had, none, or nothing
was_marked() {
  was_there=''
  [ -f "$MARK" ] || return 1
  while read -r _ was saved _; do [ "$saved" != "$1" ] || was_there="$was"; done < "$MARK"
  [ -n "$was_there" ]
}
# the mark's first line, and its last: one that was cut short is no mark
read_mark() {
  read -r mark_word mark_format mark_old mark_version < "$MARK" && [ "$mark_word $mark_format" = "mabel-swap 1" ] && grep -q '^end$' "$MARK" || return 1
  case "${mark_old#.old-}" in
    "$mark_old" | '' | *[!0-9]*) return 1 ;;
  esac
}

put_back_moved() {
  if is_there "$OLD/$saved"; then rm -rf "$place" && put_in "$OLD/$saved" "$place"
  elif [ "$was" = none ]; then rm -rf "$place"
  else is_there "$place"; fi
}
put_back_copied() {
  if [ "$was" = none ]; then rm -rf "$place"; return; fi
  # in its place already: nothing to write, so a folder that can't be written to is no failure
  if plain_file "$OLD/$saved" && plain_file "$place" && same_file "$OLD/$saved" "$place"; then return 0; fi
  # the copy made beside the place has a hidden name only this installer uses (LINUXINSTALL-48): a
  # player's own <name>.back-<number> is never taken for it. The daemon's folder gets only the whole file
  back_dir="${place%/*}"
  [ "$back_dir" != "$DATA/installed" ] || back_dir="$DATA"
  back_tmp="$back_dir/.${place##*/}.back-$$"
  # a link or a folder in its place is taken away, never written through or into
  if [ -L "$place" ] || [ -d "$place" ]; then rm -rf "$place"; fi
  { cp -RPp "$OLD/$saved" "$back_tmp" && put_in "$back_tmp" "$place"; } || { rm -f "$back_tmp"; return 1; }
}
# put the old of everything the mark names back; fails when something stayed in $OLD. CAN_START: what
# stayed there is none of what Mabel runs on. With no mark nothing was moved yet
CAN_START=''
put_back() {
  CAN_START=yes
  [ -f "$MARK" ] || return 0
  put_rc=0
  while read -r how was saved place; do
    case "$how" in
      moved) put_back_moved ;;
      copied) put_back_copied ;;
      *) continue ;;
    esac || { echo "Mabel install: couldn't put back $place: it is in $OLD/$saved." >&2
      put_rc=1
      case "$how $saved" in moved* | "copied unit") CAN_START='' ;; esac
    }
  done < "$MARK"
  return "$put_rc"
}
# the swap is over, one way or the other: what it left on the disk is flushed before the mark goes
close_swap() {
  SWAP_OPEN=''
  [ -d "$SWAP" ] || return 0
  flush && rm -f "$MARK" && flush && rm -rf "$SWAP" "$REPAIR_NOTE"
}
# the mark stays too, so the next login tries again: this is for when that doesn't help either
write_repair_note() {
  echo "An update of Mabel stopped half-way, and the version before it couldn't be fully put back.

Log out and in again first (or restart the PC): Mabel then tries once more by itself.
If it still doesn't open, run this line in a terminal. Your settings, plugins and maps stay:

  curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/v$1/deploy/linux/install.sh | sh

${OLD_LEFT}" > "$REPAIR_NOTE" || echo "Mabel install: couldn't write $REPAIR_NOTE." >&2
}

STOPPED=''
WAS_ACTIVE=''
# set when an earlier run's half could not be put back: this one goes in over it, and its mark and its
# folder stay the first old install's. LOST: nothing of that old install is left
HALF=''
LOST=''
# left_half: what is in is half of each, and the mark stays for the next login
left_half() {
  KEEP_OLD=yes
  FAIL_CODE="$ENDS_HALF"
  OLD_LEFT="What is left of the version before is in $OLD."
  [ -d "$OLD" ] || OLD_LEFT="Nothing is left of the version before."
  write_repair_note "$VERSION"
  BACK_NOTE="The old install could NOT be fully put back. $OLD_LEFT"
  service_active || BACK_NOTE="$BACK_NOTE Mabel is STOPPED."
}
# back_out: the old install of what this run swapped put back, and the service started again if this
# run took it down; BACK_NOTE says which of those happened (the last line is only as true as that)
BACK_NOTE=''
# what a run ends with once the old Mabel answers again: why the new one was not kept (LINUXINSTALL-57)
BACK_CODE="$ENDS_PUT_BACK"
back_out() {
  SWAP_OPEN=''
  trap '' INT TERM HUP PIPE QUIT
  # the recovery before a run over a half has stopped Mabel too
  [ -z "$HALF" ] || STOPPED=yes
  # a new Mabel that started but never answered may still run: no file of it goes before it has stopped
  CAN_START=''
  if [ ! -d "$OLD" ] || { [ -n "$STOPPED" ] && ! stop_mabel; } || ! put_back; then
    # the old program, its Node and its unit are all back: Mabel runs while a smaller file is missing. Not
    # when the next login puts Mabel's own record back: what the player adds until then would be lost
    if [ -n "$STOPPED" ] && [ -n "$CAN_START" ] && ! was_marked record; then
      user_systemctl daemon-reload || true
      user_systemctl restart "$SERVICE" || true
    fi
    left_half
    return 1
  fi
  FAIL_CODE="$ENDS_UNCHANGED"
  back_tail=''
  user_systemctl daemon-reload || true
  if [ -n "$STOPPED" ]; then
    FAIL_CODE="$ENDS_SILENT"
    if ! user_systemctl restart "$SERVICE"; then
      back_tail=" Mabel is STOPPED: the old one wouldn't start either, see 'journalctl --user -u mabel'."
    elif wait_for_answer; then
      FAIL_CODE="$BACK_CODE"
      rm -f "$RESTART_MARK"
      back_tail=" Mabel is running again, as it was."
    else
      back_tail=" Mabel was started again, but it doesn't answer: see 'journalctl --user -u mabel'."
    fi
  fi
  # only now: until here a stop leaves the mark, and the next login does this again. One that can't be
  # removed does no harm: the next login finds everything in its place
  close_swap || true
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

# The old install is gone, so nothing can be put back: what is in stays, when it is a whole install that
# answers. One that runs isn't stopped for this
keep_what_is_in() {
  if [ -f "$DATA/.mabel-version" ] && { service_active || user_systemctl restart "$SERVICE"; } && wait_for_answer; then
    close_swap || true
    echo "The old install is no longer there. Mabel $(cat "$DATA/.mabel-version") is installed and answers, so it stays."
    return 0
  fi
  left_half
  die "$BACK_NOTE"
}
# a first install that was stopped: there is no old one, so nothing of it stays
take_first_away() {
  { stop_mabel && put_back; } || { left_half; die "$BACK_NOTE"; }
  close_swap || true
  clear_stage
  FAIL_CODE="$ENDS_SILENT"
  die "it was the first install of Mabel here, and what there was of it is taken away. Run the install line again."
}
# recover: --recover's whole work. A run that is still at it holds the lock, so this one ends there.
# It ends with 0 only when a Mabel answers
recover() {
  if [ -d "$DATA" ]; then take_lock; fi
  if [ ! -f "$MARK" ]; then
    echo "No install of Mabel was stopped half-way: there is nothing to put right."
    exit "$ENDS_UNCHANGED"
  fi
  trap '' INT TERM HUP PIPE QUIT
  if ! read_mark; then
    FAIL_CODE="$ENDS_HALF"
    die "$MARK isn't one this installer wrote, or it was cut short. Nothing was changed: run the install line again."
  fi
  VERSION="$mark_version"
  OLD="$DATA/$mark_old"
  NEW="$DATA/.new-${mark_old#.old-}"
  echo "The install of Mabel $VERSION was stopped half-way. Putting the old install back."
  if [ ! -d "$OLD" ]; then keep_what_is_in; return 0; fi
  if was_marked mabel.mjs && [ "$was_there" = none ]; then take_first_away; fi
  STOPPED=yes
  back_out || die "$BACK_NOTE"
  clear_stage
  [ "$FAIL_CODE" = "$ENDS_PUT_BACK" ] || die "$BACK_NOTE"
  echo "$BACK_NOTE"
}
if [ -n "$RECOVER" ]; then
  recover
  exit 0
fi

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
user_systemctl show-environment > /dev/null 2>&1 ||
  die "systemd's user manager didn't answer. Log in at the computer (or with 'loginctl enable-linger') and run this again. Nothing was changed."
valid_version "$VERSION" || die "this folder isn't a Mabel release (its name is $(basename "$HERE"))."
umask 077
# A folder (or a link to one) can't hold the plugin choice, whether or not one is given: mv would put the
# new file inside it and the install would say it worked (PLUGINS-87). Looked at before anything is made
WANTED="$DATA/plugins-wanted.json"
if [ -d "$WANTED" ]; then die "$WANTED is a folder: move it away and run this again. Nothing was changed."; fi
if [ ! -d "$DATA" ]; then
  mkdir -p "$DATA" || die "couldn't make $DATA (is its parent read-only?). Nothing of Mabel was changed."
  did "made $DATA"
fi
# a run that was stopped half-way is put right first, by its own copy of the installer, which knows its mark
if [ -f "$MARK" ]; then
  recovered=0
  sh "$SWAP/install-release.sh" --recover || recovered=$?
  case "$recovered" in
    0) did "put right an install that was stopped half-way" ;;
    13) busy ;;
    *)
      if [ -f "$MARK" ]; then echo "  the old install couldn't be put back whole: this release goes in over it"
      else did "put right an install that was stopped half-way (no Mabel answers from it)"; fi
      ;;
  esac
fi
take_lock
if [ -f "$MARK" ]; then
  HALF=yes
  # a run that now ends with nothing changed still leaves that half
  FAIL_CODE="$ENDS_HALF"
  if read_mark; then OLD="$DATA/$mark_old"; fi
  [ -d "$OLD" ] || LOST=yes
fi
STATUS="$(mktemp "${TMPDIR:-/tmp}/mabel-status.XXXXXX")" || die "couldn't make a file in ${TMPDIR:-/tmp} (is the disk full?). Nothing was changed."
INSTALLED="$(cat "$DATA/.mabel-version" 2> /dev/null || true)"
if valid_version "$INSTALLED" && is_older "$VERSION" "$INSTALLED"; then
  [ -n "$ALLOW_DOWNGRADE" ] ||
    die "Mabel $INSTALLED is installed, and this release, $VERSION, is older. Nothing was changed. To go back to it anyway, run this again with MABEL_VERSION=$VERSION set."
  echo "Going back from Mabel $INSTALLED to $VERSION, as you asked."
fi
if ! valid_version "$INSTALLED" && [ -e "$DATA/mabel.mjs" ]; then
  echo "Mabel is already installed here with no version record (an install by hand): whether this release, $VERSION, is older can't be told, so it is not checked."
fi

# --- the plugin choice's place, looked at before anything is changed (PLUGINS-87, LINUXINSTALL-41) ------
# A link to a file is never replaced by a plain
# file, so a run that would write a choice refuses it; a run with none leaves the link alone.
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
if [ -n "$CHOICE" ] && [ -L "$WANTED" ]; then die "$WANTED is a link: this install would replace it with a file of its own. Move it away and run this again, or edit the file it points to. Nothing was changed."; fi
if [ -e "$LAUNCHER_RECORD" ] && [ ! -f "$LAUNCHER_RECORD" ]; then die "$LAUNCHER_RECORD is a folder or not a plain file: move it away and run this again. Nothing was changed."; fi

# the daemon's record of the choice goes with the choice (LINUXINSTALL-40): only a plain file is copied (LINUXINSTALL-55)
if [ -n "$CHOICE" ] && is_there "$RECORD" && ! plain_file "$RECORD"; then die "$RECORD is not a plain file: move it away and run this again. Nothing was changed."; fi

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
remove_stale "$DATA"/.new-* "$DATA"/.*.back-* "$BIN"/.mabel.new-* "$BIN"/.launcher-*.new-* "$BIN"/.mabel.back-* "$BIN"/.*-mabel.back-* "$BIN"/.*-mabel.new.back-* "$UNIT_DIR"/.mabel.service.new-* "$UNIT_DIR"/.mabel.service.desktop-* "$UNIT_DIR"/.mabel.service.back-* "$UNIT_DIR"/.mabel-update.*.new-* "$UNIT_DIR"/.mabel-update.*.back-*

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
NEW_START_OFF=''
if [ -n "$NO_UPDATES" ]; then
  # a new file each time: Mabel obeys each one once, over an older yes saved in Settings (LINUXINSTALL-73)
  NEW_START_OFF=yes
  if [ -d "$START_OFF" ]; then die "$START_OFF is a folder: move it away and run this again. Nothing was changed."; fi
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
NEW_UPDATE_UNITS=''
for unit in $UPDATE_UNITS; do
  if same_file "$HERE/$unit" "$UNIT_DIR/$unit"; then continue; fi
  NEW_UPDATE_UNITS="$NEW_UPDATE_UNITS $unit"
  ready_file "$HERE/$unit" "$UNIT_DIR/$unit" "$UNIT_DIR/.$unit.new-$$"
done

# --- the program and Node: copied beside the old, then swapped in, and the old put back if it fails ----
# marked <moved|copied> <had|none> <name in $OLD> <its place>: one line of the mark. What an earlier
# run's mark already names keeps its line: that one tells of the old install, this run would tell of a half
marked() { was_marked "$3" || printf '%s %s %s %s\n' "$1" "$2" "$3" "$4"; }
marked_move() { marked moved "$(had "$DATA/$1")" "$1" "$DATA/$1"; }
marked_copy() { marked copied "$(had "$OLD/$1")" "$1" "$2"; }
swap_lines() {
  if [ -n "$HALF" ]; then grep -E '^(moved|copied) ' "$MARK" || true; fi
  for item in $ITEMS; do marked_move "$item"; done
  [ -z "$NEW_PROGRAM" ] || marked_move .mabel-version
  [ -z "$NEW_CMD" ] || marked_copy command "$BIN/mabel"
  [ -z "$NEW_UNIT" ] || marked_copy unit "$UNIT_DIR/$SERVICE"
  for unit in $NEW_UPDATE_UNITS; do marked_copy "$unit" "$UNIT_DIR/$unit"; done
  for put in $LAUNCH_PUT; do marked_copy "launchers/$put" "$BIN/$put"; done
  [ -z "$NEW_RECORD" ] || marked_copy launchers.sha256 "$LAUNCHER_RECORD"
  if [ -n "$CHOICE" ]; then
    marked_copy wanted "$WANTED"
    marked_copy record "$RECORD"
  fi
  # moved, not copied: the old one goes back with its time, which Mabel knows it by
  [ -z "$NEW_START_OFF" ] || marked_move "${START_OFF##*/}"
  # the restart mark this run makes: the old install it puts back has nothing to be restarted for
  is_there "$RESTART_MARK" || marked_move "${RESTART_MARK##*/}"
}
# write_mark [swap_lines]: with no lines it says only that this run stops Mabel. What was made ready is on
# the disk before the mark is, and the mark before what it tells of. Written in one go, so a full disk
# is seen; a mark that is there is replaced by one rename, and is there until then
write_mark() {
  mark_text="$(echo "mabel-swap 1 ${OLD##*/} $VERSION" && { [ $# = 0 ] || "$@"; } && echo end)" &&
    { [ -d "$SWAP" ] || { rm -rf "$SWAP" && mkdir "$SWAP"; }; } && rm -rf "$SWAP/installer.new" "$MARK.new" &&
    cp "$HERE/install-release.sh" "$SWAP/installer.new" && put_in "$SWAP/installer.new" "$SWAP/install-release.sh" &&
    printf '%s\n' "$mark_text" > "$MARK.new" && flush && put_in "$MARK.new" "$MARK" && flush
}
# keep_copy <file> <name in $OLD> <what it is>: what this run replaces, kept until the restart works
keep_copy() {
  if [ -n "$LOST" ] || [ ! -e "$1" ] || was_marked "$2"; then return 0; fi
  { mkdir -p "$(dirname "$OLD/$2")" && cp -RPp "$1" "$OLD/$2"; } || die "couldn't keep the old $3 (is the disk full?). Nothing was changed."
}
# keep_aside <name>: the old one goes aside. One that an earlier run put in, over an old one that is
# kept or over nothing, isn't kept
keep_aside() {
  if [ -n "$LOST" ] || is_there "$OLD/$1" || { was_marked "$1" && [ "$was_there" = none ]; }; then rm -rf "${DATA:?}/$1"
  elif is_there "$DATA/$1"; then put_in "$DATA/$1" "$OLD/$1"; fi
}

if [ -n "$NEW_PROGRAM$NEW_NODE$NEW_CMD$NEW_UNIT$NEW_UPDATE_UNITS$CHOICE$NEW_START_OFF$LAUNCH_PUT$NEW_RECORD" ]; then
  clear_stage
  { mkdir "$NEW" && { [ -n "$HALF" ] || mkdir "$OLD"; }; } || die "couldn't make a folder in $DATA (is the disk full?). Nothing was changed."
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
  [ -z "$NEW_CMD" ] || keep_copy "$BIN/mabel" command "mabel command"
  [ -z "$NEW_UNIT" ] || keep_copy "$UNIT_DIR/$SERVICE" unit "$SERVICE"
  for unit in $NEW_UPDATE_UNITS; do keep_copy "$UNIT_DIR/$unit" "$unit" "$unit"; done
  [ -z "$CHOICE" ] || keep_copy "$WANTED" wanted "plugin choice"
  for put in $LAUNCH_PUT; do keep_copy "$BIN/$put" "launchers/$put" "$put"; done
  [ -z "$NEW_RECORD" ] || keep_copy "$LAUNCHER_RECORD" launchers.sha256 "record of the console launchers"

  # everything is in place beside the old: only now does it stop the service. Not interrupted from
  # here: not until the new install has answered, or the old one is back (the stop may be what a
  # Ctrl-C would cut, leaving it stopped), and the end of the run puts the old one back.
  trap '' INT TERM HUP PIPE QUIT
  # an update always has the old install to go back to, whether or not its service was up at this moment,
  # and so has a run over a half, which the recovery stopped
  if [ -n "$UPDATE$HALF" ] || service_active; then WAS_ACTIVE=yes; fi
  if [ -n "$NEW_PROGRAM$NEW_NODE$CHOICE$NEW_START_OFF$UPDATE" ] && [ -n "$WAS_ACTIVE" ]; then
    # marked before the stop: a run that ends right after it leaves a Mabel the next login starts
    if [ -z "$HALF" ] && ! write_mark; then
      close_swap || true
      die "couldn't write down what the swap changes (is the disk full?). Nothing was changed."
    fi
    SWAP_OPEN=yes
    stop_failed=''
    user_systemctl stop "$SERVICE" || stop_failed=yes
    # one that ends with an error may still have taken the service down: then it is this run's to start again
    if service_stopped; then STOPPED=yes; fi
    if [ -n "$stop_failed" ] || [ -z "$STOPPED" ]; then back_to_old "couldn't stop Mabel to replace it"; fi
    did "stopped Mabel to replace it"
  fi
  SWAP_OPEN=yes
  # what the daemon recorded of the choice goes with it (LINUXINSTALL-40): the new daemon reads the new
  # file into installed.json, and an old file put back beside that record would be read as another choice.
  # Copied with the daemon that writes it stopped
  if [ -n "$CHOICE" ] && [ -z "$LOST" ] && is_there "$RECORD" && ! was_marked record; then
    { cp -RPp "$RECORD" "$OLD/record" && plain_file "$OLD/record"; } || back_to_old "couldn't keep the old plugin record"
  fi
  write_mark swap_lines || back_to_old "couldn't write down what the swap changes (is the disk full?)"

  # swap: the old of each item goes aside, the new goes in; the version record is out first and in
  # last, so a swap that stopped half way is never taken for a finished install
  if [ -n "$NEW_PROGRAM" ]; then
    keep_aside .mabel-version || swap_failed "move the old version record"
  fi
  for item in $ITEMS; do
    keep_aside "$item" || swap_failed "move the old $item aside"
    put_in "$NEW/$item" "$DATA/$item" || swap_failed "move the new $item in"
  done
  if [ -n "$NEW_PROGRAM" ]; then
    echo "$VERSION" > "$DATA/.mabel-version" || swap_failed "write the version record"
  fi
  if [ -n "$NEW_CMD" ]; then
    put_in "$CMD_NEW" "$BIN/mabel" || swap_failed "put the mabel command in place"
  fi
  if [ -n "$NEW_UNIT" ]; then
    put_in "$UNIT_NEW" "$UNIT_DIR/$SERVICE" || swap_failed "put the $SERVICE user service in place"
  fi
  for unit in $NEW_UPDATE_UNITS; do
    put_in "$UNIT_DIR/.$unit.new-$$" "$UNIT_DIR/$unit" || swap_failed "put $unit in place"
  done
  for put in $LAUNCH_PUT; do
    put_in "$BIN/.launcher-$put.new-$$" "$BIN/$put" || swap_failed "put $put in place"
  done
  if [ -n "$NEW_RECORD" ]; then
    put_in "$LAUNCHER_RECORD_NEW" "$LAUNCHER_RECORD" || swap_failed "write the record of the console launchers"
  fi
  if [ -n "$CHOICE" ]; then
    put_in "$WANTED_NEW" "$WANTED" || swap_failed "put the plugin choice in place"
  fi
  if [ -n "$NEW_START_OFF" ]; then
    { printf '' > "$NEW/start-off" && keep_aside "${START_OFF##*/}" && put_in "$NEW/start-off" "$START_OFF"; } ||
      swap_failed "write down that automatic updates are off"
  fi
  # printf, not `: >`: dash ends the whole script (status 2) on a failed redirect of a special builtin, skipping the || below
  # (both choices are read as the daemon starts, so they need the restart too)
  if [ -n "$NEW_PROGRAM$NEW_NODE$NEW_UNIT$CHOICE$NEW_START_OFF" ]; then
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
if [ -n "$NEW_UPDATE_UNITS" ]; then did "wrote the units that install an update"; else unchanged "the units that install an update are set up"; fi

# --- the service: the old install is kept until it has restarted, and put back if it hasn't -----------
# the files that are in stay in, and no Mabel answers from them. The old install may be the only working
# copy (a run killed half way leaves the service off, so the next run is this case): it is kept, with
# whatever older ones are, until a release has answered, and named in `kept`
leave_new_in() {
  trap '' INT TERM HUP PIPE QUIT
  SWAP_OPEN=''
  kept=''
  FAIL_CODE="$ENDS_SILENT"
  if [ -n "$HALF" ]; then left_half; kept=" $BACK_NOTE"; return 0; fi
  keep_old_note
  close_swap || true
}
# post_fail <what failed> <what to do>: with the service stopped by this run, the old install goes back
# and starts; otherwise the new files stay, and the next run finishes the job
post_fail() {
  if [ -n "$STOPPED" ]; then back_to_old "$1"; fi
  leave_new_in
  if [ -z "$HALF" ] && mabel_answers; then FAIL_CODE="$ENDS_UNCHANGED"; fi
  die "$1. $2$kept"
}
user_systemctl daemon-reload || post_fail "systemd's user manager refused 'daemon-reload'" "The files are in place: run this again once it answers, and Mabel is restarted then."
user_systemctl enable "$SERVICE" > /dev/null 2>&1 || post_fail "couldn't enable $SERVICE" "See 'systemctl --user status $SERVICE'. Run this again once that is fixed."
# With the service not running, whatever answers on its port isn't it (LINUXINSTALL-38): another program,
# or another Mabel whose "answer" would otherwise be taken for this install's. Only a message: nothing
# is read or sent on the strength of what answers.
PORT="$(service_port)"
port_accepts() {
  9>&- "$DATA/node/bin/node" -e 'const s = require("node:net").connect({ host: "127.0.0.1", port: Number(process.argv[1]) }); s.setTimeout(2000); s.on("connect", () => process.exit(0)); s.on("error", () => process.exit(1)); s.on("timeout", () => process.exit(1));' "$PORT"
}
if ! service_active && port_accepts; then
  if mabel_answers; then
    post_fail "Another Mabel is already answering on port $PORT, and it isn't the service this install set up" "Stop that one (or log out and in again), then run this again."
  else
    post_fail "Another program is using port $PORT" "Close it, then run this again: Mabel is started then."
  fi
fi
if [ -e "$RESTART_MARK" ] || ! service_active; then
  # a restart takes a running service down too: with the old one running, it is this run's to start again
  if [ -n "$SWAP_OPEN" ] && [ -n "$WAS_ACTIVE" ]; then STOPPED=yes; fi
  user_systemctl restart "$SERVICE" || post_fail "couldn't start Mabel" "See 'journalctl --user -u mabel'. Run this again once that is fixed: it will start it."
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

if [ -n "$NEW_START_OFF" ]; then
  did "set automatic updates to off, for Mabel and its plugins. Settings, then Updates, turns them on again"
fi

# --- wait for it, then say where to find it ------------------------------------------------------------
answered=''
if wait_for_answer; then answered=yes; fi
if [ -z "$answered" ] && [ -n "$SWAP_OPEN" ] && [ -n "$WAS_ACTIVE" ]; then
  # a unit of Type=simple is "started" once its process is: a release that crashes at start passes
  # the restart, and only this tells. A run that replaced a working install does not keep it.
  STOPPED=yes
  if [ -n "$FELL" ]; then BACK_CODE="$ENDS_FELL"; else BACK_CODE="$ENDS_SLOW"; fi
  back_to_old "the new Mabel was started but $NO_ANSWER"
fi
if [ -z "$answered" ]; then
  leave_new_in
  die "Mabel was installed but $NO_ANSWER: see 'journalctl --user -u mabel'.$kept"
fi
# what waits for an update to be asked for: only now, since an install that is put back may have had none.
# Mabel works without it, so a refusal is said and the install stands (LINUXINSTALL-70)
wait_for_requests() {
  # the list is two words: two units
  # shellcheck disable=SC2086
  user_systemctl enable $UPDATE_UNITS > /dev/null 2>&1 || return 1
  [ -z "$NEW_UPDATE_UNITS" ] || { user_systemctl restart mabel-update.path; return; }
  user_systemctl is-active --quiet mabel-update.path || user_systemctl start mabel-update.path
}
wait_for_requests || echo "Note: systemd didn't take mabel-update.path, so Mabel on this PC won't update itself. See 'systemctl --user status mabel-update.path'; running this install line again tries once more."
# answered: from here the new install stays. The old one goes only once the mark has, or the next login
# would put back what is no longer there
trap '' INT TERM HUP PIPE QUIT
if ! close_swap; then
  KEEP_OLD=yes
  # the updater is told what is true now: this release is in and answers
  if [ -n "$UPDATE" ]; then FAIL_CODE=0; else FAIL_CODE="$ENDS_HALF"; fi
  die "Mabel $VERSION is installed and running, but $SWAP couldn't be removed (is the disk full, or read-only?): remove that folder, or the old install is put back at the next login"
fi
clear_stage
# whatever ends the run now, this release is in and answers
[ -z "$UPDATE" ] || FAIL_CODE=0
remove_stale "$DATA"/.old-*
trap 'exit "$FAIL_CODE"' INT TERM HUP
# the next run may start: nothing opened below holds it up
exec 9>&-
if [ -n "$UPDATE" ]; then
  echo "Mabel $VERSION is installed and running."
  exit 0
fi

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
    # the whole path: the folder isn't on a fresh install's PATH (LINUXINSTALL-79). The ~ is the player's shell's
    # shellcheck disable=SC2088
    echo "  ~/.local/bin/mabel run -- <the game's command>"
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
trap 'exit "$FAIL_CODE"' INT TERM HUP

# --- last: the page for setting up this PC ------------------------------------------------------------
# Mabel's first primary device is the first one to open it (PAIRING-59). `install-open` opens the
# PC's own page when there's a screen and no primary device yet, or prints the link: the install
# leaves the network switch off, so the PC is normally the first (LINUXINSTALL-26). A Mabel that
# stopped answering since the status above doesn't fail the whole install.
echo
"$BIN/mabel" install-open || echo "Mabel couldn't say whether to open its page: open http://localhost:4310/ on this PC, or the link above."
