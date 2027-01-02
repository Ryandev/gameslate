# One-step install on Linux

**#23, the Linux part, first slice.** One line in a terminal installs Mabel on a Linux PC
(Debian, Ubuntu, ChimeraOS, SteamOS's desktop mode, any systemd distribution), with nothing else
to install and no administrator rights, and ends by showing a QR code to scan on the phone. The
Windows installer is `windows-installer.md`; macOS is ruled out (`docs/os.md`).

Decided already (#23's comments, the maintainer): Mabel ships its own Node, kept privately
beside the app; updates are automatic; uninstall happens in the browser UI and clears what
Mabel made; Debian and Ubuntu belong in this install, and the ptrace note is said, never fixed
by changing the sysctl.

```
curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/<release tag>/deploy/linux/install.sh | sh
```

The README's line names a release **tag**, never `main`: a tag can't move (the tag ruleset,
`docs/signing.md`), so what a player runs is what was released.

## What runs, in order

`deploy/linux/install.sh` (the **stub**, POSIX `sh`) is the only thing the pipe runs. It fetches,
checks and hands over; it holds no logic that matters after the checks.

It also takes the player's choice of game plugins, `--plugins <ids separated by commas, or none>`
or `MABEL_PLUGINS` (all by default, no question), and hands it to the installer inside the
tarball, which writes `plugins-wanted.json` beside the install's data. It fetches no plugin and
runs no plugin code: what it adds is the tag's own copy of the core's index, read to check the ids
(`plugins-separate.md`, PLUGINS-27).

1. **This computer.** Linux, x86_64, not root, a home folder, a systemd user manager that
   answers, and `curl`, `tar`, `gzip`, `systemctl`, `mktemp`, `find`, `sort` and a sha256 tool
   (GNU `tar` runs `gzip` itself). Anything else stops it before a download.
2. **The tag's files** (the trust anchor): `verify-release.mjs`, `install-release.sh`,
   `print-address.mjs`, `node-pin`, `root.json`, `release-key.json`, `mabel.service`,
   `mabel`, the console launchers (`bin/<name>-mabel`), `gs-steam-entry`, `gs-steam-entry.mjs`,
   `known-plugins.json`, `LICENSE` and `THIRD_PARTY_NOTICES.md`, each fetched from
   `raw.githubusercontent.com/mabelguide/mabelguide/refs/tags/<tag>/…` (`refs/tags/`, so a branch
   named like the tag can't stand in) for the release being installed (not necessarily the tag the README's line names).
3. **Node,** at the version and sha256 `node-pin` names (the Linux build of the pin in
   `deploy/windows/node.json`), from nodejs.org. Its sha256 is checked before it is unpacked or run.
4. **The release's files** from its GitHub release: `mabel-X.Y.Z.tar.gz` and its `.sha256`,
   `update-manifest.json` and `.sig`, `linux-manifest.json` and `.sig`, `release-key.json` and
   `.sig`. The tarball's sha256 is checked before it is opened.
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
The Linux tarball carries the same bytes of the daemon bundle, its WebAssembly and the web app
(one build makes both; neither holds a plugin, PLUGINS-69), so the signed manifest vouches for each
of them in the tarball.
It does not vouch for the files only Linux has: the installer, the QR printer, the command and the
unit. Those must equal the tag's copies, which is what the tag's protection is for. **The tarball
itself is not named in the Windows manifest**: its own signed entry, `linux-manifest.json`, names it
(LINUXINSTALL-20).

## Security design (`.claude/rules/security-design.md`)

| What | Controlled by | Goes to, through |
|---|---|---|
| The requests: this PC's address, curl's own User-Agent, the time, which release and files | the core (fixed URLs under `github.com/mabelguide/mabelguide`, `raw.githubusercontent.com/mabelguide/mabelguide`, `nodejs.org/dist`); the version comes from GitHub's redirect for "latest" or from `MABEL_VERSION`, checked to be `N.N.N` | GitHub and nodejs.org, over https only |
| What the stub runs: the tag's files | whoever can move the tag (the maintainer; a tag ruleset limits it) | this PC, as the player, in a private temporary folder |
| The tarball and signed files, `linux-manifest.json` (the tarball's name, address, size, sha256, version, serial and notes) among them | the release job; the key chain is the updater's; the entry's fields are the build's own (the tag's version and notes, the tarball's bytes, the committed statement's serial) | read by Node's check; run only after it |
| The temporary folder | the stub (`mktemp -d`, mode 0700), removed on exit and on Ctrl-C | this PC |
| The service the install starts | the tag's `mabel.service`, a sandboxed user service | systemd's user manager |
| The QR and address | the daemon's own `mabel status` text; only an `http://` IPv4 link with a port is drawn | the terminal; nothing is sent |

Nothing is sent from this PC but the GETs above. **Accepted risk:** whoever controls the tag
controls what the stub runs, as whoever controls the repo's Actions controls what the updater
installs (`updates.md`). The Node override variables below exist for the tests and are said aloud.

## Criteria (`deploy/linux/`, `tests/linux-install*.test.ts`)

- **LINUXINSTALL-01** Run with no argument, the stub installs the latest release (found by GitHub's
  redirect for `releases/latest`, so no API limit applies), and with `MABEL_VERSION=X.Y.Z` (a
  leading `v` allowed) installs that one. Anything that isn't three numbers is refused.
- **LINUXINSTALL-02** It refuses, with a plain message and before downloading anything, on a system
  that isn't Linux (naming Windows' Setup.exe and that macOS isn't supported), on one that isn't
  x86_64, when `HOME` isn't a folder, when it runs as root (`sudo sh`, a root shell: Mabel
  installs for the user who plays), when the systemd user manager doesn't answer
  (`systemctl --user show-environment`), and when `curl`, `tar`, `gzip`, `systemctl`, `mktemp`,
  `find`, `sort` or a sha256 tool is missing, naming every missing one. Every refusal ends
  "Nothing was installed.".
- **LINUXINSTALL-03** Node is downloaded at the version the tag's `node-pin` names and used
  only if its sha256 is that pin's. A different file stops the install before anything is unpacked.
  A Node that can't be run where it was unpacked (a temporary folder mounted `noexec`) is said so,
  naming `TMPDIR`, not as a wrong version.
- **LINUXINSTALL-04** The tarball's sha256 is checked against its `.sha256` before the tarball is
  opened: a mismatch stops the install, and nothing is unpacked or written under the home folder.
- **LINUXINSTALL-05** A tarball holding a link, a device, an absolute name or a `..` name is refused
  before it is unpacked. (The test writes those archives byte by byte: GNU and BSD `tar` don't
  share the flags that would make them.)
- **LINUXINSTALL-06** The signature chain is checked as the updater does (`updates.md`,
  UPDATES-11): the statement against the root key in the tag's `root.json`, the manifest against the
  release key the statement names; a statement that ended or whose end date is no date
  (`2020-13-45`), a revoked release key, a root key of `null`, a signature by another key or over
  other bytes, and a manifest for another version than the tag's are each refused, and nothing is
  written under the home folder.
- **LINUXINSTALL-07** Every file of the unpacked tarball is checked: those the manifest vouches for
  (the daemon bundle, its WebAssembly, `web/`) match its sizes and sha256s and none is
  missing; the installer, the QR printer, the command, the unit, the entry in
  Steam (`gs-steam-entry`, `gs-steam-entry.mjs`), `LICENSE`, `THIRD_PARTY_NOTICES.md` and every
  console launcher in `bin/` (`bin/<name>-mabel`: LINUXINSTALL-42) (all of which are installed or run) equal the tag's copies; any other
  file the installer never reads is `README.md` or `PLUGIN-EXCEPTION.md`; any other has only the
  tarball's signed entry to vouch for it (LINUXINSTALL-58).
- **LINUXINSTALL-08** Only when every check has passed does the installer inside the tarball run,
  with the checked Node folder; its exit code is the install's.
- **LINUXINSTALL-09** The installer needs no administrator rights and writes only under the home
  folder: the app in `~/.local/share/mabel`, the command in `~/.local/bin`, the unit in
  `~/.config/systemd/user`. It makes the three folders the unit's sandbox needs (`installed`,
  `local-assets`, `downloads`), replaces the app as a whole, and never touches those three, nor
  `plugins/` (an older install's folder: the tarball holds none, PLUGINS-72), so
  an update keeps the player's plugins and built maps. The command and the unit are written beside
  their place and renamed over it, so a link there is replaced, never written through.
- **LINUXINSTALL-10** Mabel's own Node sits at `~/.local/share/mabel/node`, the one the
  checks ran under, beside a record of its sha256; it is replaced only when the pin's sha256
  differs.
- **LINUXINSTALL-11** The `mabel.service` user service is enabled and started, and restarted
  only when something it runs changed (the app, the Node, the unit); a stopped service is started.
  The installer waits up to `MABEL_WAIT_SECONDS` (180) for `mabel status` to answer, and
  fails saying where to read the log when it doesn't. Mabel loads every plugin before it answers, which takes
  a slow PC about a minute. It waits no longer for a Mabel that can't answer: one that systemd leaves down, or
  that has ended twice since it was started (systemd starts one that ended again after 3 s), seen so at two looks
  in a row. Of the time the PC sleeps, all but the first 30 s isn't counted. (the lead, 2027-01-01)
- **LINUXINSTALL-12** It prints `mabel status`'s own links and, under them, a QR code for the
  "If that doesn't open" link: the PC's IP address, never a `.local` name, which Android doesn't
  resolve (`pairing.md`, PAIRING-36). The code is Settings' own encoder (`packages/web/src/qr.ts`,
  bundled into `deploy/linux/print-address.mjs`), so no dependency is added, drawn in black and white
  colours so it scans on any terminal. With no home-network address it says so and draws none.
- **LINUXINSTALL-13** Running it again changes nothing: each step says "already as it should be",
  the service isn't restarted, and the summary says nothing needed changing. (What "as it should
  be" means is LINUXINSTALL-28's.) After a changed
  release, it says what it replaced.
- **LINUXINSTALL-14** When `kernel.yama.ptrace_scope` is 1 or more (Debian and Ubuntu), it says
  that Mabel then reads only games it started itself, through `~/.local/bin/mabel run -- <game>`, and
  that it leaves the setting alone. At 0 or with no Yama it says nothing.
- **LINUXINSTALL-15** The install never changes a system setting: the only system programs it calls
  beyond reading and downloading are `systemctl --user`'s; it never calls `sysctl`, `sudo` or writes
  `/proc` or `/etc`.
- **LINUXINSTALL-16** The release's tarball carries `install-release.sh` and `print-address.mjs`
  (`tools/package-release.mjs`), and the verifier knows every file this release's tarball can hold: a file
  added to the release list without the verifier fails a test.
- **LINUXINSTALL-17** `deploy/linux/node-pin` is the Linux Node of `deploy/windows/node.json`:
  one pin, two files, held equal by a test.
- **LINUXINSTALL-18** `deploy/linux/print-address.mjs` is exactly what
  `tools/build-print-address.mjs` makes from its source and `qr.ts`: a test fails when either changed
  without the bundle (`node tools/build-print-address.mjs` rewrites it).
- **LINUXINSTALL-19** `verify-release.mjs` and `tools/update-signing.mjs` agree: a statement and a
  manifest signed by the release tools verify, and a signature of the other kind doesn't (UPDATES-02).
- **LINUXINSTALL-25** The stub is one function called on its last line, so a download cut short
  (`curl | sh` runs what has arrived) runs nothing: no request, no file.
- **LINUXINSTALL-26** The install doesn't open the network to other devices. The release's
  `mabel.service` keeps the gaming PC's `MABEL_NETWORK_ACCESS=always` (NETWORK-08,
  `network-access.md`) between `# gaming-pc-only: begin` and `end` lines; the unit a desktop gets
  is that file without them, so the switch is off by default, the player turns it on in Settings
  and can turn it off again (PAIRING-59's accepted risk rests on that, and on the PC's own page
  normally being the first to load: PAIRING-47). The installer refuses a unit that still sets the
  switch or lost its `ExecStart` outside the markers. Its last step is `mabel install-open`
  (the Chimera install's, PAIRING-52): it opens the PC's page or prints its link, and a failure of
  it doesn't fail the install. With the switch off `status` has no address, and the QR printer says
  where the switch is ("Let other devices on this network connect") instead of drawing a code.
- **LINUXINSTALL-27** An update that fails leaves a working install. Every new file (the app, the
  folders, a new Node) is copied beside the old, in `~/.local/share/mabel/.new-<pid>`, with
  its modes made writable by the player (a tarball folder at `0555` can't stop the next update);
  only then is the service stopped, the old of each item moved to `.old-<pid>`, the new moved in,
  and `.mabel-version` removed first and written last. A failure in the copy changes nothing
  (the service isn't stopped); a failure in the swap puts the old install back and starts it
  again. The stub's temporary folder is removed even when the tarball's folders were read-only.
- **LINUXINSTALL-28** Running the line again says what is true. Before touching a file it checks
  that the user manager answers. It compares every file of the app (and `web/` as a
  tree, so a missing, changed or extra file counts) and Node's record and program with the
  checked release, and a file that differs is put right, said in its line. A change to any of
  them or to the unit leaves `.restart-needed` until a restart works, so a failed `daemon-reload`
  or restart is redone by the next run, even when every file then matches; "Nothing to change"
  is said only without one. (Node's own files beyond its program aren't compared: hashing a
  whole Node costs more than it's worth; its sha256 record and `bin/node` are.)
- **LINUXINSTALL-29** A release older than the installed one is refused ("2.0.0 is installed, and
  this release, 1.0.0, is older"), compared as numbers, unless `MABEL_VERSION` names it; then
  it says "Going back from Mabel 2.0.0 to 1.0.0, as you asked.". It changes nothing when it
  refuses. (The updater refuses a downgrade too: UPDATES-12.)
- **LINUXINSTALL-30** The release key can't be rolled back: the tag's own `release-key.json` is
  fetched, and a release whose statement has a lower serial, or the same serial with other bytes,
  is refused ("its release key was replaced"). A higher serial is fine: a new statement may be put
  on the latest release before the next tag (`docs/signing.md`).
- **LINUXINSTALL-31** A download that reaches its size cap is refused after it too: curl before
  8.4 doesn't enforce `--max-filesize` on an answer with no length, and curl 8.14 with `--retry`
  cuts a bigger one off at the cap and exits 0 (seen on the gaming PC, 2026-12-23).
- **LINUXINSTALL-32** Every file of the tag is fetched from `refs/tags/<tag>/…`, never from a bare
  `<tag>/…`, which a branch of the same name could answer.
- **LINUXINSTALL-33** Nothing is stopped before the command and the unit are ready. The
  `mabel` command and the desktop's unit are copied beside their places (and the old ones
  kept in `.old-<pid>`) in the same checked step as the app's files, so a full disk, a read-only
  folder, or a folder where the command or unit should be fails with "Nothing was changed", the
  service still running. The two are renamed into place with the swap, and the old install is
  kept until `daemon-reload`, `enable` and the restart have worked: if one fails after the
  service was stopped, the old app, Node, command and unit are put back, the service is started
  again, and the message says whether it is running or stopped. (Completes LINUXINSTALL-27.)
  The old install is kept until the new one has answered `mabel status` (a unit of
  `Type=simple` is "started" once its process is, so a release that crashes at start passes the
  restart); one that doesn't answer, when this run replaced a running install, is replaced by the
  old one, started again. INT, TERM, HUP, PIPE and QUIT are ignored from before the stop until then
  (a broken output pipe or Ctrl-\ ends nothing), and any other end (a closed terminal, a restart
  mark that can't be written) puts the old install back the same way. A folder that can't be made
  (a read-only parent) also ends with "Nothing of Mabel was changed". A stop that
  fails but left the service down is started again, and the message says so.
  A restart that fails on a changed unit alone is put back too: it stopped the service as well.
- **LINUXINSTALL-34** Nothing is left behind: no copy of the unit stays in
  `~/.config/systemd/user`, and what a run that was killed left (`.new-<pid>`, `.old-<pid>`, the
  command's and the unit's copies) is removed by the next run, once its process is gone, except `.old-<pid>`: it can be all that
  is left of the old install, so it goes only once this run's new install has answered: a release
  that doesn't answer, with the service off before (a run killed half way leaves it so), keeps this
  run's `.old-<pid>` and the message names it, as does a release that can't be started.
- **LINUXINSTALL-35** The last line of a failed update says what is true: "the old install is put
  back" only when it was; when a move back failed it says the old install could NOT be fully put
  back and where what is left of it is (`.old-<pid>`, which is then kept). "Mabel is STOPPED" is
  said only when a stop succeeded, and the version record is put back only when this run moved it.
- **LINUXINSTALL-36** An install with no `.mabel-version` (put there by hand) can't be compared
  for age, and the installer says so rather than staying silent. It checks nothing more or less
  than before.
- **LINUXINSTALL-37** The README's by-hand steps don't turn the network switch on for a desktop:
  they name the `# gaming-pc-only` lines of `mabel.service` to delete, and the one-step install.
- **LINUXINSTALL-38** A taken port is said plainly, and never taken for success (#988). (a) The
  daemon, when its port is held by another program (`EADDRINUSE`), prints one line, "Another
  program is using port 4310.", with the real port, and exits with code 98 and no stack trace
  (the trace goes to the `mabel:network` debug log); any other failure to listen still ends as
  a fatal error. (b) The service unit has `RestartPreventExitStatus=98`, so systemd leaves it
  stopped instead of restarting it every 3 seconds. (c) Before the installer starts a service that
  isn't running, it asks whether the port (`MABEL_PORT`, 4310) accepts a connection: when it
  does and `mabel status` doesn't answer, it says "Another program is using port 4310"; when
  `status` answers, the Mabel there isn't the service this install set up (that one isn't
  running), so it says "Another Mabel is already answering on port 4310" and what to do. Either
  way it says nothing of "installed and running", exits 1, and puts the old install back when it
  had stopped it. (That `status` answers is a message only, never trusted for a decision about
  what to read or send.) Tests: `LINUXINSTALL-38` in `tests/linux-install*.test.ts`,
  `packages/daemon/src/network/listeners.test.ts` and `packages/daemon/src/cli/start-notes.test.ts`.
- **LINUXINSTALL-20** The signature covers the tarball: the release has `linux-manifest.json`, the
  Linux install's own signed entry, apart from the Windows `update-manifest.json`: `format` 1,
  `product` `mabel-linux`, `version`, `serial` (the committed release-key statement's),
  `tarball` (`name` `mabel-X.Y.Z.tar.gz`, `url` the release's download address for it, `size`,
  `sha256`) and `notes` (the tag's). Its signature is the release key's under a kind of its own
  (`mabel-linux-manifest-v1`), so it never verifies as the Windows manifest or the statement,
  nor they as it, and the Windows updater never takes it. The release job builds it beside the manifest,
  the vouch job compares its name, size and sha256 with the tarball (as it does the zip), the one
  signing step signs both (no new key, secret or permission), and publish needs both files.
  `verify-release.mjs` refuses a release with no entry, one signed by another key or kind, one for
  another version, product, name or address, a serial above the statement's, and a tarball whose
  size or sha256 differs from it, and a format, size or serial that isn't a whole number, and an
  entry over 64 KB. `install.sh` fetches the entry and its signature and runs the verifier without
  `--stage` before anything opens the tarball (not even `tar -t`), accepting only that call's own
  success line ("signed entry and tarball checked for Mabel X.Y.Z"); the tree check follows the
  unpacking. A test records every `tar` call and sees none on the release's tarball when the entry
  is bad. The installer, the unit and the command are then vouched for by the key, as well as being
  equal to the tag's copies (LINUXINSTALL-07). This protects against someone who controls only the
  release's files: the verifier and the root key come from the same tag, so whoever controls the tag
  controls the check (the accepted risk above). A key id read from a signature
  file is never printed unless it is 16 hex digits, and the sha256 file's own name is not echoed.
  `MABEL_VERSION` keeps the stub the player ran and takes only the verifier from the tag, so a
  new file the verifier needs, or a new way of calling it, would break older install lines: the
  stub's call is kept compatible with every verifier it can be run against, and a change to it needs
  a new stub in the README's line. The same goes for the plugin choice: the stub passes
  `--plugins` or `--plugins-default` and reads the tag's `known-plugins.json`, so with
  `MABEL_VERSION` naming an older tag whose installer doesn't know those options, or a tag with no
  `known-plugins.json`, the install stops ("doesn't know the option", or the list is unreadable)
  before anything is changed: such a release is installed with the stub of its own day
  (PLUGINS-27).
- **LINUXINSTALL-39** The tarball is reproducible: `tools/package-release.mjs` packs with
  `tools/reproducible-tar.mjs` (sorted names, owner 0 with no names, time 0, mode 0755 for folders
  and executables and 0644 for the rest, a gzip header with no time and a fixed system byte), not
  the machine's `tar`, so the same files give the same bytes whatever the time, the umask or the
  creation order, and the maintainer can compare the vouch job's tarball hash with a local one
  (`docs/signing.md`). A link, a special file or a path too long for a tar header is refused. Equal
  bytes also need the same Node (the deflate stream is zlib's) and the same built files, which a
  second machine's `yarn build` has not been shown to give.
- **LINUXINSTALL-40** An update that is put back (it didn't answer, or the swap failed) puts back what
  the new daemon recorded of the plugin choice too, not only `plugins-wanted.json`: the old
  `installed/installed.json` is kept beside the old install when a choice is written and restored
  with it (removed, when there was none). Otherwise the old file, under another `installId`, is read
  again as a new choice (plugins the player took out are wanted again), and an old default "all" is
  ignored for the failed run's choice, which then stays (`first-start-choice.test.ts` pins both
  reads). The daemon had no answer to give the player in the meantime, so nothing of theirs is lost.
  (the lead, #1090 review, #1105, 2026-12-29)
- **LINUXINSTALL-41** A link to a file at `plugins-wanted.json` is never replaced by a plain file: a
  run that would write a choice stops before anything is written, saying the file is a link and that
  nothing was changed; a run with no choice to write leaves the link and its target as they are.
  (decided in #1105: refuse, since writing through the link would be neither atomic nor put back by
  a move.)
- **LINUXINSTALL-42** The install puts every file the download holds in `bin/` but `mabel`
  itself (the console launchers: `n64-mabel` and the like) in `~/.local/bin` beside the
  `mabel` command, mode 755. The list is what the download's `bin/` holds when the install runs,
  never a list in the installer: a launcher added to the release is installed with no change to
  the script. Each is a tag copy (LINUXINSTALL-07), fetched by the stub like `deploy/mabel`:
  a test fails when a launcher `tools/package-release.mjs` puts in `bin/` is missing from the
  verifier's copies or the stub's fetch list. An install line older than a launcher fetched no copy of it:
  then the tarball's signed entry vouches for it alone (LINUXINSTALL-58). (the lead, #1120)
- **LINUXINSTALL-43** A launcher is handled with the command's care (LINUXINSTALL-09, 33): made
  ready beside its place and renamed over it, the old kept until the restart works and put back
  with the command when the new version doesn't answer or the swap fails (a launcher that wasn't
  there is removed again), and one already equal to the release's is not written, so a rerun
  changes nothing and says "already as it should be".
- **LINUXINSTALL-44** A launcher the player changed is never overwritten. The install records what
  it put in `~/.local/share/mabel/launchers.sha256` (`sha256sum`'s format: the sha256, two
  spaces, the file's name). A launcher that differs from the release's replaces the installed one
  only when it still matches that record; otherwise (changed by the player, copied by hand, or
  put by no install) it stays as it is, the release's copy is put beside it as `<name>.new` in the
  same folder, and the output says so, naming both. The record is put back with the launchers.
  (decided by the lead, #1120)
- **LINUXINSTALL-45** The end of the install says in one line how to start a console game: run its
  launcher with the game (the example it names is LINUXINSTALL-50's); and where that is written
  (`docs/install-linux-manual.md`, step 5). It says nothing of consoles when the release holds no
  launcher. It comes before the Steam question, so `install-open` is still the last thing it does.
- **LINUXINSTALL-46** A launcher already in `~/.local/bin` that no install recorded and that equals
  the release's (copied there by hand, `docs/install-linux-manual.md` step 3) is taken over: the
  install records it, writes nothing, puts no `<name>.new` and says nothing but "unchanged". One that
  differs and has no record is treated as the player's change (LINUXINSTALL-44). (the lead, #1120)
- **LINUXINSTALL-47** A launcher's name that is a link, or is not a plain file (a folder, a pipe),
  is left alone whatever it holds or points at: nothing is written through it or beside it (no
  `<name>.new`: that copy is only for a changed plain file), it gets no line in the record, and the
  output names it and says why ("left <name> in <folder>: it is a link" or "... it is not a plain
  file"). (the lead, #1120)
- **LINUXINSTALL-48** What the install makes only to move a file into place (the copy of a
  launcher or of the command while it is put in place or put back) has a hidden name only the
  installer uses (`.launcher-<name>.new-<pid>`, `.<name>.back-<pid>`), and the clean-up of an
  install that was interrupted removes only names of that form whose process is gone. A player's
  own `<name>.back-<number>`, `mabel.back-<number>` or folder of that kind is never removed. The
  installer's own leftovers go: those of a killed run at the next run, and those of a run that
  fails part way at once. (the lead, #1120)
- **LINUXINSTALL-49** A `<name>.new` is replaced only while it is a plain file the install wrote:
  the record (LINUXINSTALL-44) holds a line for it with the sha256 it still has. When it is
  anything else (the player's own merge in it, a link, a folder, a file the record has no line
  for) it is left as it is, the release's copy is not put anywhere, and the output says so naming
  the file. A `.new` already equal to the release's copy is recorded and written no more.
  (the lead, #1120)
- **LINUXINSTALL-50** The closing line (LINUXINSTALL-45) names a launcher as its example only when
  that launcher is in `~/.local/bin` as the release's own copy and the program it starts (the
  path after `run --` in it) is present; it gives the command with its full path and the
  manual's address on GitHub at the release's tag. When no launcher qualifies it is one line
  saying what each console launcher needs, naming none as ready. (the lead, #1120)
- **LINUXINSTALL-51** When every launcher the release holds is left alone (LINUXINSTALL-47), the
  record loses the old lines of those launchers: a record that would be empty replaces a
  non-empty one. A release with no launcher and no record writes none (LINUXINSTALL-45).
  (the lead, #1120)
- **LINUXINSTALL-52** A launcher already equal to the release's but not executable is made
  executable and recorded. A folder where the record belongs stops the install before anything is
  written. A first install that does not answer does not say an old install is kept. A launcher
  kept as the player's says it isn't the one this installer put there, not that they changed it.
  (the lead, #1120)
- **LINUXINSTALL-53** The README and the manual give the install line itself, naming a release's
  tag, and point at nothing that says the line isn't finished. (the lead, #1120)
- _LINUXINSTALL-21 (not built: Settings' side, #1316) Mabel updates itself on Linux, with
  Settings' switch and **Install now**, as on Windows: "Updating itself" below says how, and all of it but
  LINUXINSTALL-71 is built. The switch is on until the player turns it off: nothing saved is on
  (or off where LINUXINSTALL-73 says so), and a saved off stays off. An install of 2.6.0 or older has no updater: running the install line once more
  brings it. The line goes on updating any install._
- _LINUXINSTALL-22 (not built: `uninstall.md` owes it) Uninstall from Settings on Linux, which
  clears what the install made: the app folder, the command, the unit (disabled first), and the
  data when the player says so. The install records its version in `~/.local/share/mabel/.mabel-version`
  for it._
- _LINUXINSTALL-23 (not built: later slices of #23) The Steam launch wrappers that
  `deploy/install-chimeraos.sh` makes (the entry in Steam is offered: STEAMENTRY-07); Steam as a Flatpak (its
  games run in the Flatpak's own PID namespace); a Debian or Ubuntu check on a real machine;
  Avahi absent; ARM computers and the Steam Deck's read-only system._
- _LINUXINSTALL-24 (not built: a decision) Whether the user service should keep running when the
  player isn't logged in (`loginctl enable-linger`, which needs administrator rights). Until then
  Mabel runs from login to logout._

## Updating itself (#1436)

**The maintainer, 2027-01-01:** "you cannot expect users to re-run the install process, we need to be a few
taps in the UI or fully automated". The design is #1436; the criteria below are its security
review's answers (2027-01-01).

`mabel.service` is boxed in: it can't write its own program, and it can't reach systemd. That stays, so
a second user unit does the work, outside the box:

1. Mabel leaves an empty file in its runtime folder: a tap on **Install** leaves `update-now`, the switch
   leaves `update-when-idle`.
2. `mabel-update.path` sees it and starts `mabel-update.service`, which runs `mabel.mjs apply-update`
   under the Node already installed.
3. That takes the request away, fetches the release's signed files, checks them with the root key already
   installed, and unpacks the tarball in a folder Mabel can't write.
4. The checked release's own `install-release.sh --update` does the swap, and puts the old install
   back when the new one doesn't answer.
5. How it went is in `~/.local/share/mabel/update/result.json`, which Mabel can read and can't write.

### What goes out, who controls it, who receives it

| What | Who controls it | Who receives it |
|---|---|---|
| GETs of `release-key.json`, `linux-manifest.json` and their signatures, from `releases/latest/download/` | the core: fixed addresses | GitHub |
| Mabel's own look (LINUXINSTALL-74): the same four, then `update-manifest.json` and its signature for the notes, unless that version's are kept | the core: fixed addresses | GitHub, about once a day while the switch is on, and on Check now |
| A GET of the tarball, its address made from the signed version | the signed entry | GitHub |
| A GET of Node, only when the release's pin differs from the installed one | the tarball's `node-pin`, covered by the signed entry | nodejs.org |
| This PC's address, the time, default headers | the network, the core | the same |
| The request files: nothing in them, two fixed names | Mabel (a tap, or the switch) | the unit, on the same PC |
| `result.json`: versions, times, words of a closed list | the unit | Mabel, which checks its form |

**Assumed hostile:** the boxed-in Mabel (a plugin that broke out of its sandbox), GitHub and the network.
The most a broken-into Mabel can do is have the newest release we signed installed, or try to.
**Residual:** a program running as the player outside the box can change any of this, as it can every
file the player owns; and a network that blocks GitHub stops updates, but installs nothing.

### The installer's own safety (`install-release.sh`)

- **LINUXINSTALL-54** A stop at any moment of the swap (a power cut, `kill -9`) leaves no PC without
  Mabel. Before Mabel is stopped a mark is written to
  `~/.local/share/mabel/.swap/mark`, beside a copy of this installer; before the first file is moved it also
  says what will change and whether each was there before. Both are flushed to the disk, with the old and
  new files. While the mark is there, `install-release.sh --recover` (that copy) puts the old install
  back and starts it, and can itself be stopped and run again; of a first install it leaves nothing. The next
  run of any installer does this before anything else. The mark goes once the new install has answered, the
  old one is back and was started, or a run has ended by itself saying what it left (LINUXINSTALL-34). The
  old install's files go after it, never before, and a signal interrupts neither. No file is put back under
  a Mabel that still runs. With the old install gone, a whole new one that answers stays and isn't stopped.
  A mark that was cut short is taken for none of ours, and nothing is changed on its word. Tested by stopping the
  installer at every moment around each step that changes something, and the putting back the same way.
- **LINUXINSTALL-55** The install copies only plain files from the install it replaces. A record of the
  plugin choice (`installed/installed.json`) that isn't a plain file is named, and the run ends before
  anything is changed. It is copied with Mabel stopped, and a plain file is what is put back.
- **LINUXINSTALL-56** One run of the installer at a time, by hand or by the updater: a second one says
  another is running, changes nothing and ends. The lock is the kernel's (`flock`, of util-linux), so a
  run that was killed holds nothing. What the run opens at its end (Steam, the page) doesn't hold it.
- **LINUXINSTALL-57** `--update` is how the updater runs the installer, and every later release keeps it:
  `install-release.sh --update --node <folder> --node-sha256 <sha256>`. It asks nothing, offers nothing to
  Steam and opens no page: it ends once the new Mabel answers. A release that doesn't answer is always
  put back, whether or not the service was up just before. Its exit code says how it went, whatever ended it, a
  signal and a full disk included:

  | Code | `--update` | `--recover` |
  |---|---|---|
  | 0 | the release is installed and answers, even if its mark couldn't be removed | what was stopped half-way is put right, and a Mabel answers |
  | 10 | nothing was changed | there was nothing to put right |
  | 11 | the old install is put back, and answers: the new one didn't go in or couldn't be started | never |
  | 12 | the old install couldn't be fully put back, now or by an earlier run (LINUXINSTALL-72) | the same |
  | 13 | another install is running | the same |
  | 14 | the files are right, the old install's or the same release's, and no Mabel answers | the same; a first install that was stopped is taken away, so none does |
  | 15 | as 11, but the new Mabel was in and ended each time it was started, or systemd left it down (LINUXINSTALL-11) | never |
  | 16 | as 11, but the new Mabel was in, ran and didn't answer in time | never |

  Mabel is asked on the port its service is set to (`MABEL_PORT` in an
  `Environment=` line, a drop-in's too; one from an `EnvironmentFile=` isn't seen, and then 4310 is asked). Each
  question has a limit of 10 s, and the wait for an answer is LINUXINSTALL-11's 180 s, on a clock that
  setting the time doesn't move. Without `--update` or `--recover`, a failed run ends with 1, as before.
- **LINUXINSTALL-72** When the old install can't be fully put back, Mabel may not be there to say so. The
  mark and what is left of the old install stay, so the next login tries again by itself; when its program,
  Node and service are all back it is started, and only a smaller file is missing; not when
  its record of the plugins is still to be put back, since a plugin added meanwhile would be lost. A file that is in its
  place already isn't written again. And
  `~/.local/share/mabel/HOW-TO-REPAIR-MABEL.txt` says so in plain words, with the install line to run if that
  doesn't help. The install line goes in over such a half, and the mark goes on naming the
  first old install: when that release fails too, the first one is still what is put back, or what the next
  login tries again. A tap on Install doesn't: it has the unit try once more to put
  the old install back, which stops Mabel and so takes the request away. Once the old one is back, the next tap
  installs. The file goes once Mabel is whole. _(the lead,
  2027-01-01)_

### What a release's tarball may hold

- **LINUXINSTALL-58** A release may hold files an older updater, or an older install line,
  doesn't know. Once the tarball's size and sha256 are the signed entry's (LINUXINSTALL-20), any plain file
  and folder in it is accepted. Refused are a link, a special file, a name that leaves the folder,
  and a second top folder. A file the tag or the Windows manifest also vouches for must still equal it
  (LINUXINSTALL-07). Tested with the install line of the last release, kept as a fixture, and a release
  holding files it never heard of.
- **LINUXINSTALL-59** The tarball holds `node-pin`, so the signature covers which Node
  is installed. The updater downloads Node only when that sha256 differs from the installed one's, and
  unpacks it only when the download matches. A tarball with no readable `node-pin` is refused.

### The updater (`mabel.mjs apply-update`, `packages/daemon/src/updates/`)

- **LINUXINSTALL-60** The checks are the installed Mabel's, never the new release's: its
  built-in root key, its statement floor (UPDATES-35), its redirect rules and size limits (UPDATES-10,
  29 to 34). In order: the statement, the signed Linux entry, the version, the tarball's size and sha256,
  then what it holds. A wrong signature, a changed file, an older statement and a version below the
  installed one are each refused; the installed version is "up to date". Nothing of the release runs before
  all of them passed.
- **LINUXINSTALL-61** It works in one fixed folder, `~/.local/share/mabel/update/`, which
  the boxed-in Mabel can't write, and empties its downloads (`work/`) there at each start and end, before the result is written, so a loop of requests
  can't fill the disk. It writes nowhere Mabel can write, and reads nothing Mabel wrote.
- **LINUXINSTALL-62** It keeps its own record of the newest key statement (UPDATES-13) in
  that folder, never Mabel's. A record there that can't be read stops every update and is said,
  never reset.
- **LINUXINSTALL-63** A version that was put back because it failed is remembered there. The switch doesn't
  try it, or an older one, again; a tap does, and a newer version installs as usual. One that was stopped (a
  logout, a shutdown, a hang) is tried again, and remembered the same way when it is stopped a second time. A record that can't be
  read stops the switch alone: a tap goes on and takes it away, and the next put-back writes a new one.
- **LINUXINSTALL-64** The switch never updates under a game: after the download and the
  checks, just before the installer runs, the updater asks the running Mabel whether a game is being
  read, on the port its service is set to; an answer that redirects, or is over 4 KiB, is none. If one is, or
  Mabel doesn't answer, nothing is installed. A tap installs at once (UPDATES-15).
  - It reads the saved Updates switch again then too: turned off meanwhile, or not to be read, nothing is
    installed, and the result says `switched-off`. What Mabel saved can only stop an update here, never start one.
    A tap isn't asked. (the lead, 2027-01-01)
- **LINUXINSTALL-65** How it went is one file, `result.json` in that folder, replaced whole.
  Its words are a closed list, and nothing a download said is in it:

  | Field | What |
  |---|---|
  | `format` | 1 |
  | `at` | when it was written, ms since the epoch |
  | `asked` | `now` (a tap) or `idle` (the switch) |
  | `installed` | the version installed when it was written |
  | `outcome` | one of the kinds below |

  | `outcome.kind` | With | Means |
  |---|---|---|
  | `working` | `step`: `checking`, `downloading` or `installing`; `version`, null while checking | the unit has the request and is at it |
  | `up-to-date` | | the newest release is the installed one |
  | `installed` | `version`, `from` | the update is in and answered |
  | `game-running` | `version` | the switch's update waits: a game is being read |
  | `switched-off` | `version` | the switch was turned off while its update was fetched, or can't be read; nothing was installed |
  | `held` | `version` | it failed before, or was stopped twice, so the switch leaves it; a tap tries it |
  | `put-back` | `version`, `why` | the old install is back. `failed`: the new one didn't go in or couldn't be started; `crashed`: it ended each time it was started, or systemd left it down; `no-answer`: it ran and didn't answer in 180 s; `interrupted`: the PC stopped half-way |
  | `half-installed` | `version` | the old install couldn't be fully put back: the next login tries again, and LINUXINSTALL-72's file says what to run |
  | `refused` | `reason`: UPDATES-19's list | a check failed; nothing was installed |
  | `failed` | `reason`: `unreachable`, `disk`, `busy` (another install runs), `no-answer` (Mabel didn't say whether a game is read), `silent` (the old install is back and doesn't answer, code 14: the switch doesn't try that version again), `internal` | it couldn't finish; nothing was installed |
  | `off` | `reason`: `no-key`, `record-unreadable`, `not-a-release` (LINUXINSTALL-69) | this install can't update itself |

  A `working` left by a stop is closed by the unit at the next login or the next request, and so is an
  `installed` whose version a login has put back since.

### The units (`deploy/linux/mabel-update.service`, `mabel-update.path`)

- **LINUXINSTALL-66** A request is an empty file in Mabel's runtime folder (`%t/mabel/`,
  which goes when Mabel stops): `update-now` or `update-when-idle`, and no other. The updater first
  gives back the room of a stopped run's downloads and says how that run ended, then removes both, without opening or
  following one, and only then does what was asked; with both there it is a tap. A folder there with something in it is left alone: nothing is installed, and
  the result says `failed`, `internal`.
- **LINUXINSTALL-67** `mabel-update.service` runs only what is installed, as the player, with
  `NoNewPrivileges=yes`, `UMask=0077` and the variables that could change what runs, whose files it
  touches or where it downloads from set there or cleared. It claims no file box. Downloads have time limits, the swap has none. It names no
  order with `mabel.service`. It waits 10 s after each run, and after 20 runs in 10 minutes
  systemd stops waiting for requests until the next login or install, so a request that can't be taken away
  doesn't ask for ever.
- **LINUXINSTALL-68** At login the service runs when a swap was left open or a result was left
  at `working`, and only then: it finishes LINUXINSTALL-54's recovery with the shell alone, since Node may be
  among the files that were moved, then says how it ended. It installs nothing that wasn't asked for.
- **LINUXINSTALL-69** Only an install made by `install-release.sh` updates itself. The
  developers' deploys (`tools/deploy-chimeraos.mjs`, `deploy/install-chimeraos.sh`) install no update
  unit and take the version record away, and the updater refuses an install without one.
- **LINUXINSTALL-70** The installer puts the two units in place with the same care as
  `mabel.service` (LINUXINSTALL-33), and enables them once the new Mabel has answered. If that fails the
  install stands, and it says that this PC won't update itself. The uninstall commands take them away.
- **LINUXINSTALL-71** Settings → Updates on Linux (UPDATES-40 to 47) words `linux.result` and `linux.request`
  with `status`, in the core's words, nothing shown that a download said:
  - `request` `after-game` with the switch on (also the minute after a game): "Mabel 2.7.0 installs once you stop
    playing." No notes, no Install. `waiting`: "Asking the updater…" (beside a greyed Install with the switch off).
    `not-picked-up`: "The updater didn't start." and Try again.
  - `working`: "Mabel 2.7.0 is installing. This page comes back by itself." (`checking`: "Checking…").
    `game-running` and `failed` with `no-answer`, switch on: the installs-once sentence. `switched-off`: with the
    switch off "Mabel 2.7.0 is available." and Install. `held`: "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It
    won't install by itself again." `put-back`: "Mabel 2.7.0 didn't install. You still have 2.6.0." (`interrupted`:
    "Mabel 2.7.0 didn't finish installing. You still have 2.6.0."; `crashed`: the `held` sentence; `no-answer`: "Mabel
    2.7.0 started but didn't answer in time, so Mabel 2.6.0 was put back. It won't install by itself again."), each with Try
    again; `failed` with `silent`, either way the switch is: "Mabel didn't answer after the update, so the old one was put
    back. It won't install by itself again." and Try again, never the installs-once sentence. A `failed` or `refused`
    word counts only while it is newer than the last check and was made by the version that runs: after a check
    since, or an install made by hand, it is gone, and what the check found (Install, or "Up to date.") shows. A `failed`
    one with a version found has Try again; `half-installed`: "Mabel
    2.7.0 only installed in part. Run the install line again to repair it." with Copy. `refused`, `failed`, `off`: one
    sentence each; `installed` for the version that runs is "Up to date." with its notes (LINUXINSTALL-75).
  - No Windows words: `update\state.json` and "its window says why" are never said. (the lead, 2027-01-01)
- **LINUXINSTALL-74** On an install that updates itself (it has the version record of LINUXINSTALL-69
  and `mabel-update.path`), `GET /api/updates` answers as on Windows, and adds `linux`. Any other Linux
  install answers that it has no updater.
  - `linux.result` is LINUXINSTALL-65's file, or null when there is none or it can't be read as one.
  - `linux.request` is `none`; `after-game` with the version, an update found with the switch on and still to be asked for, as while a game is read;
    `waiting`, asked for and not taken yet; or `not-picked-up`, still not taken 30 s later. All but
    `none` say since when.
  - The updater takes one request at a time, so one made during a run is `waiting` while the result says `working`,
    and for 30 s after that run's last word. A `working` older than 70 minutes, longer than any step takes, was cut off and no longer counts: `GET /api/updates` leaves it out (`linux.result` null), so the page never decides its age.
  - Mabel looks a minute after its start and then once a day, as on Windows (UPDATES-09), with LINUXINSTALL-60's checks,
    and downloads no release itself. With the switch on, a newer release is asked for with `update-when-idle`,
    at once when no game is read, else once the game ends; Check now does the same. One the updater holds isn't
    asked for again; one it took isn't for a day, or for an hour when its answer is `failed`.
  - A clock that is set stops none of this: the first minute and the waits are counted on one nobody sets, and a
    last look said to be ahead of the clock is due. Turning the switch on looks, and asks, anew.
  - With the switch off nothing is asked for, and a request of the switch not taken yet is taken away; one the
    updater has taken stops before the swap (LINUXINSTALL-64). Check now says which version is
    available, and **Install now** makes `update-now`.
  - The switch and what the last look found are Mabel's own record, `updates.json` in its settings folder; with no
    saved switch LINUXINSTALL-73 says what it is. A record that can't be read says so (`state-unreadable`), and
    then Mabel looks for nothing and asks for nothing.
  - The notes come from Windows' signed manifest, checked the same way, and only when it is for the same
    version. Without them the update goes on, and `notes` is empty. _(the lead, 2027-01-01)_
- **LINUXINSTALL-75** After an update, the answer has `installedNotes`: what is new in the version
  that runs, kept from the look that found it. With none known the field is left out. Windows gives the same (UPDATES-39). _(the maintainer,
  2027-01-01: the page shows "What's new" under the version after an update)_
- **LINUXINSTALL-73** Automatic updates are on from the first start, for Mabel and its plugins, and the
  install asks nothing about them. `--no-updates` on the install line makes them start off: it leaves an empty
  file, `updates-start-off`, beside `plugins-wanted.json`, before Mabel is started. While the file is there, an
  updates switch that nobody has saved is off. It is part of the swap like the plugin choice. Only the manual
  install page tells of it. (the maintainer, 2027-01-01: "have on by default, users can turn off"; #1316)
  - Each run with the option is a no said now, so it goes before an older yes saved in Settings: the run leaves a new
    file, and Mabel obeys each file once, as it starts. It saves off for itself and its plugins, and keeps in
    `updates.json` which file that was, by the time the file was made (compared for being the same, never with a
    clock). A press in Settings after that wins, at every later start. (the lead, 2027-01-01)
  - A run without the option, and an update, leave the file as it is and change no switch. No run takes it away, and
    an install that is put back has the old one again, its time too, or none.
  - Where a yes in Settings can't be told from one an earlier install left, it ends in off, and a press turns it on.
    That is so at the first start with an updater, over an install by hand that had the file and a yes saved after
    it; and when an install was cut after Mabel had obeyed its new file, a yes was pressed, and the next login then
    put the old file back. (the lead, 2027-01-01)
  - Mabel reads nothing in it. One that can't be looked at is said in the log and turns no updates on.
  - An install with no updater of its own keeps a saved switch: there the file only says what an unsaved one is.
    UPDATES-08 has the order on Windows.
  - Built for the plugins' switch and for Mabel's own, on Linux (LINUXINSTALL-74) and on Windows (UPDATES-08).

### On a real systemd, when what it runs changes (the lead, 2027-01-02)

- **LINUXINSTALL-76** `.github/workflows/linux-path.yml`, by hand or when a change touches what it runs (the Linux
  installer and units, the updater, its own scripts), takes a player's Mabel through its updates on a PC that is thrown
  away: systemd as the first process of an Arch container (ChimeraOS's and SteamOS's base), with a player who has a home
  and a user manager of their own. Mabel goes in by the release's own installer. `mabel.service`, `mabel-update.service`
  and `mabel-update.path` are the release's, with nothing added, and the service can't write its own program or see the
  player's `.ssh`. The builds are today's code numbered 999, signed with keys that are only in the script's memory.
  They differ from a release in the key, its statement, the number, and first words that trust the run's own github.com
  and, where a step needs it, end, wait or stay silent before Mabel starts. After each step one Mabel answers, its
  version record is right, nothing of a swap is left, the plugin the player chose at the install is
  there, and the settings file is as it was but for the one answer the switch saves when it is pressed. The run
  holds no secret, and keeps nothing but pictures of the page.
- **LINUXINSTALL-77** Installed with `--no-updates`, its plugin come and a newer version out, in 200 s github.com is asked nothing. Then
  Check now finds it, Install installs it, and the page left open comes back by itself. One that ends at each
  start is put back (`crashed`). Switched on by a press, one that answers after 100 s is waited for and stays; one that
  never answers is put back (`no-answer`). Settings → Updates is read at each, in LINUXINSTALL-71's words.
- **LINUXINSTALL-78** The power is cut with a new version's files in and its Mabel not yet answering: at the next start the
  old one is put back by itself (`interrupted`) and the page says so. The switch then tries that version again, and
  this time everything in the PC stands still for 200 s, longer than the installer waits for an answer, while the clock
  the installer reads goes on. The new version counts the 100 s of its start one at a time, so nearly all of them come
  after the standstill, and it goes in because the installer gives that time back (LINUXINSTALL-11). The run fails when
  it answers sooner than half of them, which would prove nothing.

  Not seen by it: a real PC going to sleep (there a timer that was set stops too), a real loss of power (the disk keeps all that was written), a game being read,
  a Node that changes with the update, the install line itself, any Linux but Arch, and ChimeraOS's own changes to it.

  First seen on 2027-01-02 (GitHub runs 53238709851 and 53246774097, 19 and 20 minutes, Arch with systemd 263): switched
  off, github.com asked nothing; the good one installed; the one that ends put back; the slow one waited for and installed; the
  silent one put back; the one cut by the power put back at the next start, and installed on the next try. In those two
  runs the slow start was one timer, over at once after the standstill, so they don't show the time given back. The
  page said each.

- **LINUXINSTALL-79** Every `mabel` command the pages of the app, the PC's launch notices, the installer, the site, the
  README or the Linux guide gives a player is written `~/.local/bin/mabel …`, never `mabel …`: the folder isn't on a fresh install's `PATH`, and a
  newcomer who typed the installer's own line got "command not found". The line for a game outside Steam is the same
  in all of them. _(#1618, 2027-01-02)_

- **LINUXINSTALL-80** What the PC itself prints on a terminal (the usage texts of `mabel`, `mabel pairing` and `mabel
  certificate`, the hints after them, the notice that Mabel's certificate needs remaking and the error of a half-done
  reset) names Mabel's command as the system it is said on has it: `~/.local/bin/mabel …` on Linux, and on Windows the
  program the install runs, quoted, where there is no `mabel` at all. The text takes the command from the system
  (`Os.mabelCommand`) and a text shared between systems is given it, never naming the Linux folder itself. _(#1621,
  2027-01-02)_

## Testing

`tests/linux-install*.test.ts` run the real scripts in a temporary home folder against a fake
release served from a local HTTP server on port 0, with `uname`, `systemctl` and `sysctl` faked on
`PATH`, keys made for the test, and no network. It can't run a real systemd or the real daemon:
what remains for a real PC is the runsheet in #23's PR. `tests/linux-update*.test.ts` hold the updater the same
way; that systemd starts it, and starts it again at login after a power cut, is seen by LINUXINSTALL-76's run.
