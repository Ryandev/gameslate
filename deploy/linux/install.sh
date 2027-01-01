#!/bin/sh
# Mabel's one-step Linux install: the part `curl … | sh` runs (docs/specs/linux-install.md).
#
#   curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/<release tag>/deploy/linux/install.sh | sh
#
# It stays small on purpose: it fetches, checks, and hands over. Nothing it downloads runs before
# it has been checked, and it never needs root. Order (LINUXINSTALL-03..08):
#   1. this PC is a 64-bit Linux with the tools it needs, and a home folder
#   2. the files the checks stand on, from the release's tag on GitHub (the tag is the trust anchor)
#   3. Node, at the version and sha256 the tag pins: used only to run the check below
#   4. the release's tarball and signed files; the tarball's sha256 is checked before it is opened
#   5. the signature chain and every file in the tarball, by deploy/linux/verify-release.mjs
#   6. only then the installer inside the tarball does the work
# The shell does no cryptography beyond a sha256 comparison: signatures are Node's.
#
# --plugins <ids separated by commas, or none> (or MABEL_PLUGINS) names the game plugins Mabel
# adds when it starts: all of the release's by default (docs/specs/plugins-separate.md, PLUGINS-27).
# The stub fetches no plugin: it only writes the choice down, after checking every id against the
# release's own list.
#
# --no-updates: automatic updates of Mabel and its plugins start off (LINUXINSTALL-73). They are on without it.
#
# MABEL_VERSION=X.Y.Z installs that release rather than the latest (and may go back to an
# older one than is installed: without it, an older release is refused).
set -eu

GITHUB="${MABEL_GITHUB_BASE:-https://github.com/mabelguide/mabelguide}"
RAW="${MABEL_RAW_BASE:-https://raw.githubusercontent.com/mabelguide/mabelguide}"
NODE_DIST="${MABEL_NODE_BASE:-https://nodejs.org/dist}"
# the three bases above exist so the tests can serve a fake release; any one set is said aloud
PROTO='=https'
if [ -n "${MABEL_GITHUB_BASE:-}${MABEL_RAW_BASE:-}${MABEL_NODE_BASE:-}" ]; then
  PROTO='=http,https'
  echo "note: MABEL_GITHUB_BASE, MABEL_RAW_BASE or MABEL_NODE_BASE is set, so this is not talking to the real GitHub or nodejs.org (a test setup)" >&2
fi

die() {
  echo "Mabel install: $*" >&2
  echo "Nothing was installed." >&2
  exit 1
}

say() { echo "==> $*"; }

sha256_of() {
  if command -v sha256sum > /dev/null 2>&1; then sha256sum "$1" | cut -d ' ' -f 1
  else shasum -a 256 "$1" | cut -d ' ' -f 1; fi
}

# fetch <url> <file> [max bytes]: https only, a size cap, nothing kept on failure
# curl before 8.4 doesn't enforce --max-filesize on an answer with no length: the size is checked after too.
# curl 8.14 with --retry cuts a bigger one off at the cap and exits 0: a file that reaches the cap is refused
fetch() {
  fetch_max="${3:-5000000}"
  curl -fsSL --proto "$PROTO" --connect-timeout 20 --retry 2 --max-filesize "$fetch_max" -o "$2" "$1" ||
    { rm -f "$2"; die "couldn't download $1"; }
  fetch_size="$(wc -c < "$2" | tr -d ' ')"
  [ "$fetch_size" -lt "$fetch_max" ] || { rm -f "$2"; die "couldn't download $1: it is $fetch_max bytes or more."; }
}

# the temporary folder goes even when the tarball's own folders were read-only
cleanup() {
  chmod -R u+rwX "$WORK" 2> /dev/null || true
  rm -rf "$WORK"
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

# The whole install is one function, called on the last line: a download cut short
# (curl | sh runs what has arrived) defines nothing complete and runs nothing.
main() {
  # --- 0. the plugin choice, checked before anything else: a list that isn't ids stops here ------------
  plugins_arg=''
  plugins_set=''
  no_updates=''
  while [ $# -gt 0 ]; do
    case "$1" in
      --plugins)
        [ $# -ge 2 ] || die "--plugins needs a list of plugin ids separated by commas, or the one word none."
        plugins_arg="$2"; plugins_set=yes; shift 2 ;;
      --plugins=*) plugins_arg="${1#--plugins=}"; plugins_set=yes; shift ;;
      --no-updates) no_updates=yes; shift ;;
      *) die "this installer doesn't know the option '$1'. The ones it takes are --plugins <plugin ids separated by commas, or none> and --no-updates." ;;
    esac
  done
  if [ -z "$plugins_set" ] && [ -n "${MABEL_PLUGINS+set}" ]; then plugins_arg="$MABEL_PLUGINS"; plugins_set=yes; fi
  WANT_IDS=''
  if [ -n "$plugins_set" ]; then
    [ -n "$plugins_arg" ] || die "--plugins needs a list of plugin ids separated by commas, or the one word none."
    if [ "$plugins_arg" = none ]; then
      WANT_IDS=none
    else
      list_rest="$plugins_arg,"
      while [ -n "$list_rest" ]; do
        list_id="${list_rest%%,*}"
        list_rest="${list_rest#*,}"
        case "$list_id" in
          none) die "'none' can't be listed beside plugin ids: give either a list or none." ;;
          '' | -* | *[!a-z0-9-]*) die "'$list_id' isn't a plugin id: they are lower-case letters, digits and dashes, separated by commas, or the one word none." ;;
        esac
        case ",$WANT_IDS," in *",$list_id,"*) ;; *) WANT_IDS="${WANT_IDS:+$WANT_IDS,}$list_id" ;; esac
      done
    fi
  fi

  # --- 1. this computer ---------------------------------------------------------------------------
  [ "$(uname -s)" = "Linux" ] ||
    die "this installer is for Linux. Windows has Mabel's Setup.exe (see the GitHub release); macOS isn't supported."
  case "$(uname -m)" in
    x86_64 | amd64) ;;
    *) die "this release is built for 64-bit Intel/AMD (x86_64) computers; this one is $(uname -m)." ;;
  esac
  case "${HOME:-}" in
    /?*) [ -d "$HOME" ] || die "your home folder, $HOME, doesn't exist." ;;
    *) die "HOME isn't set to a folder. Run this as your own user, from a normal login (not 'sudo sh' or a bare root shell): Mabel installs into your home folder." ;;
  esac
  [ "$(id -u)" != 0 ] ||
    die "this is running as root ('sudo sh', or a root shell). Mabel installs for one user, in their own home folder: run it as the user who plays, not as root and without sudo."

  missing=''
  for tool in curl tar gzip systemctl mktemp find sort; do
    command -v "$tool" > /dev/null 2>&1 || missing="$missing $tool"
  done
  command -v sha256sum > /dev/null 2>&1 || command -v shasum > /dev/null 2>&1 || missing="$missing sha256sum"
  [ -z "$missing" ] || die "these programs are missing:$missing. Install them with your distribution's package manager (on Debian or Ubuntu: sudo apt install curl tar gzip systemd coreutils findutils), then run this again."

  # the user manager must answer before anything is downloaded or written
  systemctl --user show-environment > /dev/null 2>&1 ||
    die "systemd's user manager didn't answer. Run this from a login at the computer (a desktop session, or a console login), or after 'loginctl enable-linger $(id -un)' as an administrator."

  umask 077
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/mabel-install.XXXXXX")" || die "couldn't make a temporary folder."
  trap cleanup EXIT
  trap 'exit 1' INT TERM HUP
  mkdir "$WORK/raw" "$WORK/dl" "$WORK/stage" "$WORK/node"

  # --- 2. the release, and the files the checks stand on ---------------------------------------------
  if [ -n "${MABEL_VERSION:-}" ]; then
    VERSION="${MABEL_VERSION#v}"
  else
    say "Finding the latest Mabel release"
    landed="$(curl -fsSIL --proto "$PROTO" --connect-timeout 20 -o /dev/null -w '%{url_effective}' "$GITHUB/releases/latest")" ||
      die "couldn't ask GitHub for the latest release."
    VERSION="${landed##*/v}"
  fi
  case "$VERSION" in
    '' | *[!0-9.]* | .* | *. | *..*) die "'$VERSION' isn't a release number like 1.2.3." ;;
  esac
  [ "$(echo "$VERSION" | tr -cd . | wc -c | tr -d ' ')" = 2 ] || die "'$VERSION' isn't a release number like 1.2.3."
  TAG="v$VERSION"
  TARBALL="mabel-$VERSION.tar.gz"
  say "Installing Mabel $VERSION"

  for path in deploy/linux/verify-release.mjs deploy/linux/install-release.sh deploy/linux/print-address.mjs \
    deploy/linux/node-pin deploy/update-keys/root.json deploy/update-keys/release-key.json \
    deploy/mabel.service deploy/mabel LICENSE THIRD_PARTY_NOTICES.md \
    deploy/n64-mabel deploy/ps1-mabel deploy/ngc-mabel deploy/dreamcast-mabel \
    deploy/ps3-mabel deploy/xbox360-mabel \
    deploy/gs-steam-entry deploy/gs-steam-entry.mjs packages/daemon/src/install/known-plugins.json; do
    # refs/tags/: a branch that shares the tag's name can't stand in for it
    fetch "$RAW/refs/tags/$TAG/$path" "$WORK/raw/${path##*/}"
  done

  # --- 3. Node, to run the check ---------------------------------------------------------------------
  # One line: <version> <file> <sha256>. The tag names it, and the sha256 is checked before it runs.
  read -r NODE_VERSION NODE_FILE NODE_SHA < "$WORK/raw/node-pin" || die "the release's Node pin is unreadable."
  case "$NODE_VERSION" in
    v[0-9]*.[0-9]*.[0-9]* ) ;;
    *) die "the release's Node pin has no version." ;;
  esac
  case "$NODE_VERSION" in
    */* | *..*) die "the release's Node pin has no version." ;;
  esac
  [ "$NODE_FILE" = "node-$NODE_VERSION-linux-x64.tar.gz" ] || die "the release's Node pin names an unexpected file."
  case "$NODE_SHA" in
    *[!0-9a-f]*) die "the release's Node pin has no sha256." ;;
  esac
  [ "${#NODE_SHA}" = 64 ] || die "the release's Node pin has no sha256."
  say "Downloading Node $NODE_VERSION, which Mabel keeps for itself"
  fetch "$NODE_DIST/$NODE_VERSION/$NODE_FILE" "$WORK/$NODE_FILE" 100000000
  [ "$(sha256_of "$WORK/$NODE_FILE")" = "$NODE_SHA" ] || die "$NODE_FILE doesn't match the sha256 the release pins."
  tar -xzf "$WORK/$NODE_FILE" --strip-components=1 -C "$WORK/node" || die "couldn't unpack Node."
  rm -f "$WORK/$NODE_FILE"
  node_said="$("$WORK/node/bin/node" --version 2> /dev/null)" ||
    die "couldn't run the Node it unpacked in $WORK. If ${TMPDIR:-/tmp} is mounted 'noexec', run this again with TMPDIR set to a folder that isn't (mkdir -p \"\$HOME/tmp\", then TMPDIR=\"\$HOME/tmp\" in front of 'sh')."
  [ "$node_said" = "$NODE_VERSION" ] || die "the Node unpacked isn't $NODE_VERSION."

  # --- 3b. the release's plugins: every id asked for must be one of them, before anything is downloaded ---
  INDEX_IDS="$("$WORK/node/bin/node" -e 'const t = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); const ids = t.plugins.map(p => p.id); if (!ids.every(id => /^[a-z0-9][a-z0-9-]*$/.test(id))) process.exit(1); console.log(ids.join(","));' "$WORK/raw/known-plugins.json" 2> /dev/null)" ||
    die "the release's list of plugins is unreadable."
  if [ -n "$plugins_set" ] && [ "$WANT_IDS" != none ]; then
    held_rest="$WANT_IDS,"
    while [ -n "$held_rest" ]; do
      held_id="${held_rest%%,*}"
      held_rest="${held_rest#*,}"
      case ",$INDEX_IDS," in
        *",$held_id,"*) ;;
        *)
          if [ -n "$INDEX_IDS" ]; then
            die "this release doesn't hold a plugin called '$held_id'. The plugins it holds: $(comma_space "$INDEX_IDS")."
          fi
          die "this release doesn't hold a plugin called '$held_id': it holds no plugins."
          ;;
      esac
    done
  fi

  # --- 4. the release's files ------------------------------------------------------------------------
  say "Downloading Mabel $VERSION"
  for file in update-manifest.json update-manifest.json.sig linux-manifest.json linux-manifest.json.sig release-key.json release-key.json.sig "$TARBALL.sha256"; do
    fetch "$GITHUB/releases/download/$TAG/$file" "$WORK/dl/$file"
  done
  fetch "$GITHUB/releases/download/$TAG/$TARBALL" "$WORK/dl/$TARBALL" 600000000

  # Before anything opens the tarball (not even to list it): the signed entry, its signature and
  # the tarball's size and sha256, by the verifier from the tag. Only its own success line counts.
  SIGNED="$("$WORK/node/bin/node" "$WORK/raw/verify-release.mjs" \
    --root "$WORK/raw/root.json" --release "$WORK/dl" --raw "$WORK/raw" --tag "$TAG")" ||
    die "the release failed its checks (above). Nothing was opened."
  case "$SIGNED" in
    "signed entry and tarball checked for Mabel $VERSION") say "$SIGNED" ;;
    *) die "the release's signature check didn't say it passed." ;;
  esac

  # the .sha256 comes from the same place as the tarball, so this catches a damaged download, not a
  # swapped release: the signature in step 5 is what vouches for the contents
  read -r WANT NAME < "$WORK/dl/$TARBALL.sha256" || die "$TARBALL.sha256 is unreadable."
  [ "$NAME" = "$TARBALL" ] || die "$TARBALL.sha256 names another file."
  [ "$(sha256_of "$WORK/dl/$TARBALL")" = "$WANT" ] || die "$TARBALL doesn't match its sha256."

  # --- 5. open it somewhere private, and check all of it ---------------------------------------------
  # Refuse before extracting what could write outside the folder: links, devices, absolute or ".." names.
  tar -tvzf "$WORK/dl/$TARBALL" > "$WORK/listing" 2> /dev/null || die "$TARBALL isn't a readable archive."
  cut -c1 "$WORK/listing" | grep -qv '^[-d]$' && die "$TARBALL holds a link or a special file."
  tar -tzf "$WORK/dl/$TARBALL" | grep -Eq '(^/|(^|/)\.\.(/|$))' && die "$TARBALL holds a name that leaves its folder."
  tar -xzf "$WORK/dl/$TARBALL" -C "$WORK/stage" || die "couldn't unpack $TARBALL."
  say "Checking the release's signature and every file in it"
  CHECKED="$("$WORK/node/bin/node" "$WORK/raw/verify-release.mjs" \
    --root "$WORK/raw/root.json" --release "$WORK/dl" --stage "$WORK/stage" --raw "$WORK/raw" --tag "$TAG")" ||
    die "the release failed its checks (above)."
  # a check that printed nothing didn't run: only its own "checked" line lets the install go on
  case "$CHECKED" in
    *"checked for Mabel $VERSION") ;;
    *) die "the release's check didn't say it passed." ;;
  esac

  # --- 6. the installer inside the tarball -----------------------------------------------------------
  say "The release checked out. Installing"
  set +e
  # a version the player named may be older than the installed one; the latest may not
  if [ -n "$plugins_set" ]; then set -- --plugins "$WANT_IDS"; else set -- --plugins-default "${INDEX_IDS:-none}"; fi
  sh "$WORK/stage/mabel-$VERSION/install-release.sh" --node "$WORK/node" --node-sha256 "$NODE_SHA" \
    ${MABEL_VERSION:+--allow-downgrade} ${no_updates:+--no-updates} "$@" < /dev/null
  status=$?
  set -e
  exit "$status"
}

main "$@"
