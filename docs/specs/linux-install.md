# One-step install on Linux

**#23, the Linux part, first slice.** One line in a terminal installs GameSlate on a Linux PC
(Debian, Ubuntu, ChimeraOS, SteamOS's desktop mode, any systemd distribution), with nothing else
to install and no administrator rights, and ends by showing a QR code to scan on the phone. The
Windows installer is `windows-installer.md`; macOS is ruled out (`docs/os.md`).

Decided already (#23's comments, the maintainer): GameSlate ships its own Node, kept privately
beside the app; updates are automatic; uninstall happens in the browser UI and clears what
GameSlate made; Debian and Ubuntu belong in this install, and the ptrace note is said, never fixed
by changing the sysctl.

```
curl -fsSL https://raw.githubusercontent.com/Ryandev/gameslate/<release tag>/deploy/linux/install.sh | sh
```

The README's line names a release **tag**, never `main`: a tag can't move (the tag ruleset,
`docs/signing.md`), so what a player runs is what was released.

## What runs, in order

`deploy/linux/install.sh` (the **stub**, POSIX `sh`) is the only thing the pipe runs. It fetches,
checks and hands over; it holds no logic that matters after the checks.

1. **This computer.** Linux, x86_64, a home folder, and `curl`, `tar`, `systemctl`, `mktemp` and a
   sha256 tool. Anything else stops it before a download.
2. **The tag's files** (the trust anchor): `verify-release.mjs`, `install-release.sh`,
   `print-address.mjs`, `node-pin`, `root.json`, `gameslate.service` and `gameslate`, each
   fetched from `raw.githubusercontent.com/Ryandev/gameslate/<tag>/…` for the release being
   installed (not necessarily the tag the README's line names).
3. **Node,** at the version and sha256 `node-pin` names (the Linux build of the pin in
   `deploy/windows/node.json`), from nodejs.org. Its sha256 is checked before it is unpacked or run.
4. **The release's files** from its GitHub release: `gameslate-X.Y.Z.tar.gz` and its `.sha256`,
   `update-manifest.json` and `.sig`, `release-key.json` and `.sig`. The tarball's sha256 is checked
   before it is opened.
5. **The checks,** by `verify-release.mjs` under that Node, on the tarball unpacked into a private
   temporary folder: the signature chain, then every file.
6. **The installer inside the tarball,** `install-release.sh`, which does the work under the home
   folder, with the checked Node folder.

**Why this order is safe.** Node and the verifier come from places the stub already trusts: the
release's tag over TLS, and Node's own download, hashed against a pin the tag names. Nothing from the
release's own assets runs until step 6, and the tarball is only unpacked into a temporary folder
(after a listing check for links and escaping names) to be read, never run. The Node it uses to
check is the Node it installs, so what is checked is what runs. The shell does no cryptography but
sha256 comparisons: signatures are Node's own ed25519, the same format the updater checks.

**Why the installer is in the tarball and not fetched.** The part fetched by raw URL stays small
and holds no install logic; the logic travels with the release it installs. It is still checked
equal to the tag's copy (LINUXINSTALL-07), and `install-release.sh` run by hand from an unpacked
tarball installs that tarball.

## What the signature vouches for today

`update-manifest.json` is the Windows zip's manifest (`updates.md`, UPDATES-05): it lists every
file of the zip with its sha256, signed by the release key, which the root key's statement names.
The Linux tarball carries the same bytes of the daemon bundle, its WebAssembly, the web app and the
plugins (one build makes both), so the signed manifest vouches for each of them in the tarball.
It does not vouch for the files only Linux has: the installer, the QR printer, the command and the
unit. Those must equal the tag's copies, which is what the tag's protection is for. **The tarball
itself is not named in the signed manifest** (LINUXINSTALL-20, not built, below).

## Security design (`.claude/rules/security-design.md`)

| What | Controlled by | Goes to, through |
|---|---|---|
| The requests: this PC's address, curl's own User-Agent, the time, which release and files | the core (fixed URLs under `github.com/Ryandev/gameslate`, `raw.githubusercontent.com/Ryandev/gameslate`, `nodejs.org/dist`); the version comes from GitHub's redirect for "latest" or from `GAMESLATE_VERSION`, checked to be `N.N.N` | GitHub and nodejs.org, over https only |
| What the stub runs: the tag's files | whoever can move the tag (the maintainer; a tag ruleset limits it) | this PC, as the player, in a private temporary folder |
| The tarball and signed files | the release job; the key chain is the updater's | read by Node's check; run only after it |
| The temporary folder | the stub (`mktemp -d`, mode 0700), removed on exit and on Ctrl-C | this PC |
| The service the install starts | the tag's `gameslate.service`, a sandboxed user service | systemd's user manager |
| The QR and address | the daemon's own `gameslate status` text; only an `http://` IPv4 link with a port is drawn | the terminal; nothing is sent |

Nothing is sent from this PC but the GETs above. **Accepted risk:** whoever controls the tag
controls what the stub runs, as whoever controls the repo's Actions controls what the updater
installs (`updates.md`). The Node override variables below exist for the tests and are said aloud.

## Criteria (`deploy/linux/`, `tests/linux-install.test.ts`)

- **LINUXINSTALL-01** Run with no argument, the stub installs the latest release (found by GitHub's
  redirect for `releases/latest`, so no API limit applies), and with `GAMESLATE_VERSION=X.Y.Z` (a
  leading `v` allowed) installs that one. Anything that isn't three numbers is refused.
- **LINUXINSTALL-02** It refuses, with a plain message and before downloading anything, on a system
  that isn't Linux (naming Windows' Setup.exe and that macOS isn't supported), on one that isn't
  x86_64, when `HOME` isn't a folder (a bare root shell, `sudo sh`), and when `curl`, `tar`,
  `systemctl`, `mktemp` or a sha256 tool is missing, naming every missing one. Every refusal ends
  "Nothing was installed.".
- **LINUXINSTALL-03** Node is downloaded at the version the tag's `node-pin` names and used
  only if its sha256 is that pin's. A different file stops the install before anything is unpacked.
- **LINUXINSTALL-04** The tarball's sha256 is checked against its `.sha256` before the tarball is
  opened: a mismatch stops the install, and nothing is unpacked or written under the home folder.
- **LINUXINSTALL-05** A tarball holding a link, a device, an absolute name or a `..` name is refused
  before it is unpacked.
- **LINUXINSTALL-06** The signature chain is checked as the updater does (`updates.md`,
  UPDATES-11): the statement against the root key in the tag's `root.json`, the manifest against the
  release key the statement names; a statement that ended, a revoked release key, a root key of
  `null`, a signature by another key or over other bytes, and a manifest for another version than
  the tag's are each refused, and nothing is written under the home folder.
- **LINUXINSTALL-07** Every file of the unpacked tarball is checked: those the manifest vouches for
  (the daemon bundle, its WebAssembly, `web/`, `plugins/`) match its sizes and sha256s and none is
  missing; the installer, the QR printer, the command and the unit equal the tag's copies; any other
  file the installer never reads is one of a short list; any other is refused.
- **LINUXINSTALL-08** Only when every check has passed does the installer inside the tarball run,
  with the checked Node folder; its exit code is the install's.
- **LINUXINSTALL-09** The installer needs no administrator rights and writes only under the home
  folder: the app in `~/.local/share/gameslate`, the command in `~/.local/bin`, the unit in
  `~/.config/systemd/user`. It makes the three folders the unit's sandbox needs (`installed`,
  `local-assets`, `downloads`), replaces the app as a whole, and never touches those three, so
  an update keeps the player's plugins and built maps.
- **LINUXINSTALL-10** GameSlate's own Node sits at `~/.local/share/gameslate/node`, the one the
  checks ran under, beside a record of its sha256; it is replaced only when the pin's sha256
  differs.
- **LINUXINSTALL-11** The `gameslate.service` user service is enabled and started, and restarted
  only when something it runs changed (the app, the Node, the unit); a stopped service is started.
  The installer waits up to `GAMESLATE_WAIT_SECONDS` (60) for `gameslate status` to answer, and
  fails saying where to read the log when it doesn't.
- **LINUXINSTALL-12** It prints `gameslate status`'s own links and, under them, a QR code for the
  "If that doesn't open" link: the PC's IP address, never a `.local` name, which Android doesn't
  resolve (`pairing.md`, PAIRING-36). The code is Settings' own encoder (`packages/web/src/qr.ts`,
  bundled into `deploy/linux/print-address.mjs`), so no dependency is added, drawn in black and white
  colours so it scans on any terminal. With no home-network address it says so and draws none.
- **LINUXINSTALL-13** Running it again changes nothing: each step says "already as it should be",
  the service isn't restarted, and the summary says nothing needed changing. After a changed
  release, it says what it replaced.
- **LINUXINSTALL-14** When `kernel.yama.ptrace_scope` is 1 or more (Debian and Ubuntu), it says
  that GameSlate then reads only games it started itself, through `gameslate run -- <game>`, and
  that it leaves the setting alone. At 0 or with no Yama it says nothing.
- **LINUXINSTALL-15** The install never changes a system setting: the only system programs it calls
  beyond reading and downloading are `systemctl --user`'s; it never calls `sysctl`, `sudo` or writes
  `/proc` or `/etc`.
- **LINUXINSTALL-16** The release's tarball carries `install-release.sh` and `print-address.mjs`
  (`tools/package-release.mjs`), and the verifier knows every file the tarball can hold: a file added
  to the release list without the verifier fails a test.
- **LINUXINSTALL-17** `deploy/linux/node-pin` is the Linux Node of `deploy/windows/node.json`:
  one pin, two files, held equal by a test.
- **LINUXINSTALL-18** `deploy/linux/print-address.mjs` is exactly what
  `tools/build-print-address.mjs` makes from its source and `qr.ts`: a test fails when either changed
  without the bundle (`node tools/build-print-address.mjs` rewrites it).
- **LINUXINSTALL-19** `verify-release.mjs` and `tools/update-signing.mjs` agree: a statement and a
  manifest signed by the release tools verify, and a signature of the other kind doesn't (UPDATES-02).
- **LINUXINSTALL-25** The stub is one function called on its last line, so a download cut short
  (`curl | sh` runs what has arrived) runs nothing: no request, no file.
- _LINUXINSTALL-20 (not built: the release workflow and the signed manifest must change; written out
  in #23's PR) The signature covers the tarball: a signed entry naming `gameslate-X.Y.Z.tar.gz`
  with its size and sha256, so the installer, the unit and the command are vouched for by the key and
  not only by the tag. Until then the stub says nothing of this; the maintainer decides._
- _LINUXINSTALL-21 (not built: needs the updater, `updates.md` UPDATES-08 builds it in the Windows
  tester's build only) Automatic updates on Linux, with Settings' switch, from the same signed
  manifest. Until then re-running the install line updates._
- _LINUXINSTALL-22 (not built: `uninstall.md` owes it) Uninstall from Settings on Linux, which
  clears what the install made: the app folder, the command, the unit (disabled first), and the
  data when the player says so. The install records its version in `~/.local/share/gameslate/.gameslate-version`
  for it._
- _LINUXINSTALL-23 (not built: later slices of #23) The Steam launch wrappers and the "Reset
  GameSlate pairing" shortcut that `deploy/install-chimeraos.sh` makes; Steam as a Flatpak (its
  games run in the Flatpak's own PID namespace); a Debian or Ubuntu check on a real machine;
  Avahi absent; ARM computers and the Steam Deck's read-only system._
- _LINUXINSTALL-24 (not built: a decision) Whether the user service should keep running when the
  player isn't logged in (`loginctl enable-linger`, which needs administrator rights). Until then
  GameSlate runs from login to logout._

## Testing

`tests/linux-install.test.ts` runs the real scripts in a temporary home folder against a fake
release served from a local HTTP server on port 0, with `uname`, `systemctl` and `sysctl` faked on
`PATH`, keys made for the test, and no network. It can't run a real systemd or the real daemon:
what remains for a real PC is the runsheet in #23's PR.
