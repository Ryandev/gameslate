# Updates: signed tester builds, and the updater on the tester's laptop

The first outside tester (#21: Windows 10, RetroArch, a phone as the second screen) gets fixes
without help. This is the updates half of #37. The reports half is `reports.md`.

**Decided (the maintainer, 2026-12-17, #37 comment 7798784982): both keys.**

- The **release key** is an ed25519 key. It lives only as a GitHub Actions secret, in a
  protected environment, and signs each release's manifest.
- The **root key** is an ed25519 key. It lives only on the maintainer's machine. It signs a short
  statement that names the current release key, and any replacement or revocation of it.
- **The tester's build trusts only the root public key,** which is built into it.

**Accepted risk** (the same decision): anyone who controls the repo's Actions can ship a signed
update that installs itself, until the root key revokes the release key. That includes a
compromised workflow, a dependency in the release job, or a stolen GitHub login, and whoever
holds the maintainer's GitHub token on the dev machine (agents included), who can also approve a
deployment. What narrows the risk:

- **the security controls**, set up by the maintainer in GitHub (docs/signing.md): the `release`
  environment needs the maintainer's approval for every run and admits only `v*` tags, and a tag
  ruleset lets only the maintainer create or move `v*` tags. A tag-triggered run uses the
  workflow file at the tagged commit, so a check written in the workflow can't stop a run whose
  author rewrote it;
- the signing job's own check that the tagged commit is on `main`: a guard against mistakes,
  not a security control, for the reason above;
- pinned, first-party actions only in the signing job, and no install and no dependency there;
- a statement that expires (UPDATES-13), so a release key the maintainer lost control of
  stops working by itself even when the repo can't be won back to publish a revocation.

The design follows #37's revised design after the security review (2026-12-16). Its "Updates" list
is the source of each criterion below.

## How it works

1. **A release** (`.github/workflows/release.yml`). Pushing a `v*` tag from `main` does four things:
   - `yarn verify`;
   - it builds the Windows zip;
   - it writes `update-manifest.json`, which lists the version, the zip and every file in it with
     its sha256, the plugin lock, the Node pin and the release notes;
   - a separate job, which holds the secret and runs nothing but the repo's own signer, signs
     the manifest.

   The release then carries the zip, the manifest and its signature, and the root-signed
   `release-key.json` and its signature.
2. **The check** (on Windows: the daemon, in the tester's build only. Linux' own updater has its steps in
   `docs/specs/linux-install.md`, "Updating itself"). The checks run in this order, and each
   must pass before the next starts:
   - the daemon fetches the key statement and checks it against the built-in root key;
   - it fetches the manifest and checks it against the release key the statement names;
   - it refuses a version at or below its own;
   - it downloads the zip, then checks the zip and every file in it against the manifest;
   - it compares what the new build's plugins ask for with what the installed build's plugins
     asked for.

   Only then does it write the new build, to `update/next/` beside the running `app/`.
3. **The swap** (`Mabel.cmd`). The daemon never overwrites its own files. When it is time to
   install, the daemon stops with exit code 75. The launcher then moves `app` to
   `update\previous` and `update\next` to `app`, and starts the new build. It does the same at
   any start that finds `update\next` waiting.
4. **The put back** (`Mabel.cmd`, UPDATES-21). The new build's first start is a trial: the
   launcher marks it (`update\trial`), and only the new daemon answering its own `/healthz`
   clears the mark. If the new build's process ends with the mark still there, the launcher
   moves `update\previous` back to `app`, leaves a note for it (`update\put-back`), and starts
   the build before. That build records the version that didn't start, so it never installs by
   itself again (UPDATES-25).

The tester's folder, unpacked from the zip by hand:

```
Mabel-<first version>\
  Mabel.cmd  Setup-Mabel.ps1  README-tester.txt  LICENSE  PLUGIN-EXCEPTION.md
  THIRD_PARTY_NOTICES.md
  app\       Mabel.exe, LICENSE, PLUGIN-EXCEPTION.md, mabel.mjs, web\, plugins\, …   the running build
  update\    state.json, next\ (a verified build waiting), previous\ (the build before),
             trial (a new build's first start), put-back and failed\ (a build that didn't start)
```

The launcher, the setup script and the README sit outside `app`, and an update never changes
them. A batch file that rewrites itself while it runs breaks. The firewall rule Windows makes
for `app\Mabel.exe` (WINDOWS-27) when the player allows it (NETWORK-13; an earlier setup's, WINDOWS-17
until 2026-12-18) names a path that stays the same across updates.

## Security design (`.claude/rules/security-design.md`)

| What | Controlled by | Goes to, through |
|---|---|---|
| The update check (an HTTPS GET for each of 4 release assets, with no query): the laptop's IP address, Node's own User-Agent, the time | the core (fixed URLs on `github.com/mabelguide/mabelguide`) | GitHub, about once a day while the switch is on, or when the tester taps Check now or Install now |
| The zip download: the same, plus which version was fetched | the core (the URL is built from the signed manifest's version and fixed name) | GitHub's release asset hosts |
| Redirect targets | GitHub (a `Location` header) | followed only to `github.com/mabelguide/mabelguide/releases/…`, `objects.githubusercontent.com` or `release-assets.githubusercontent.com`, over https, at most 5 hops |
| `release-key.json` and its signature | the maintainer (signed with the root key on their machine) | the updater, which checks it against the built-in root key |
| `update-manifest.json` and its signature | the release job (signed with the release key) | the updater, which checks it against the statement's release key; on Linux, Mabel's own look, for the notes only (LINUXINSTALL-74) |
| `linux-manifest.json` and its signature (the Linux install's own entry, LINUXINSTALL-20) | the release job (signed with the release key, under its own kind) | the Linux install's check (`verify-release.mjs`) and the Linux updater (LINUXINSTALL-60), never the Windows one |
| The release notes | whoever wrote the tag's message (the maintainer), carried in the signed manifest | Settings, as plain text: never Markdown, never a link |
| The release's own body, title and tag on GitHub | anyone with write access to the repo (not signed) | never read |
| The zip and every file in it | the release job's build, which the manifest pins by sha256 | `update\next`, after every check |
| What the new build's plugins ask for | the plugin authors, through pins the maintainer chose | Settings, as the cog's permission labels, before the tester says yes |
| The Updates switch, Check now, Install now, and the yes to new permissions | the PC's own page, or a device it paired (PAIRING-16, since pairing came back on 2026-12-18, as for plugin installs by URL; under the trusted-network decision of 2026-12-12 it was anyone on the home network who could open Mabel's page) | the daemon, through POSTs from Mabel's own page (`fromOwnPage`, `allowsHost`, the routes' `who: 'paired'`) |
| The release key's private half | the maintainer (made on their machine) | the `MABEL_RELEASE_KEY` secret in the `release` environment, used by one step |
| The root key's private half | the maintainer | nowhere: it stays on their machine, encrypted with a passphrase only they type |
| A put back's marks, `update\trial` and `update\put-back` (UPDATES-21, 24, 25) | the launcher writes them; the new build's daemon removes the first, the old build's the second | nobody: only whether they're there is read, never what they hold; nothing leaves the laptop, and the launcher moves only its own folders, by names it holds |
| Plugins added by URL: their manifest URLs | the plugin's author | re-read once a day and on Check now, on every build (PLUGINS-100, 102), which tells the author's server the laptop's address |

**Nothing leaves the laptop but the GETs above.** The check sends no version, no id, no cookie
and no token. GitHub sees the laptop's address, the time, and which assets are fetched. The
receiver is GitHub, not a plugin author: no plugin text or state goes into any request.

**Assumptions** (`.claude/rules/security-design.md`):

- **Anything a plugin controls is hostile.** A plugin can't reach the updater:
  - the updater's folder lies under `MABEL_APP_DIR`, which no plugin may read (WINDOWS-07);
  - no plugin may run code outside its sandbox;
  - a build holds no plugin, so an update can't change what one may do (PLUGINS-71); a plugin's
    new permissions wait for the tester at its own update (SETTINGS-95).
- **GitHub and the network are hostile too.** The updater trusts nothing it downloads until the
  checks of UPDATES-11 pass. "Newer" comes only from the signed manifest, never from a tag
  (UPDATES-12).

**How the first build is trusted.** The tester's first zip comes from the maintainer by hand,
with its sha256 sent by another way (WINDOWS-20). That zip's bundle carries the root public key.
From then on, only builds that the root key's chain signs are installed.

**Residual risks** (the accepted one above, and these):

- **Statements can be held back.** A laptop that never saw a newer key statement accepts the
  release key that the latest statement it saw names, until that statement expires. So after a
  revocation, an attacker who holds the old release key (and controls the repo's latest
  release) can still update a laptop that hasn't seen the revocation, for at most the
  statement's remaining life (at most 400 days, 180 by default). The newest serial seen is kept
  (UPDATES-13), and every release carries the current statement.
- **A stolen root key** can name any release key, and nothing the laptop holds can revoke it:
  recovery is a new zip, unpacked by hand on every laptop. So the root key is kept encrypted
  with a passphrase that is only typed (UPDATES-01), and agents never read it
  (`.claude/rules/security-design.md`).
- **The release key in CI.** The signing job's first-party actions (checkout, download-artifact)
  run on the same runner before the signing step; they are pinned and trusted. The build job's
  artifact is downloaded outside the checkout and only the manifest is read from it,
  size-capped. But the signer signs what the build job wrote, and the build job ran every
  dependency: it refuses a manifest whose tag, product, version, plugin lock or Node isn't the
  checkout's (UPDATES-04), yet the zip's hashes are the build's word. The vouch job, which
  runs nothing of the build's, writes the zip's sha256 to its summary, for the maintainer to
  compare with a local `yarn package:windows` before approving the sign job. _(code review 2026-12-17, security 1)_
- **The check can be blocked.** A network that blocks GitHub stops updates; it can't install
  anything.
- **A release can be held back.** Anything that ends a new build before it answers (a program
  running as the tester posting Quit to the tray, or a bug that lets a plugin crash Mabel
  while plugins load) has it put back and held. It goes back one step only, to the build that
  ran before; Settings says "Put back", and Install now installs it. _(code review 2026-12-19,
  security 1)_
- **A tester on a zip from before UPDATES-21** keeps the launcher that never marks a trial: no
  update changes the launcher, so they get the put back only with a new zip or installer.
- **Any program running as the tester can change `app` and `update` directly**, as it can change
  any file the tester owns. Signing guards the path from GitHub, not the laptop's own disk.

## Criteria

### Keys and the signing tool (`tools/signing-keys.mjs`, `tools/update-signing.mjs`)

- **UPDATES-01** `tools/signing-keys.mjs` makes keys with Node's own `crypto` (ed25519), with
  no new dependency:
  - `root-key <file>` makes the root key pair;
  - `release-key <file>` makes a release key pair;
  - `statement --root <file> --release <public key> --serial <n>` signs a release-key statement
    with the root key, into `deploy/update-keys/`;
  - `public-key <file>` prints a key file's public key.

  A private key is written only to a new file (never over one) outside the repository, readable
  only by its owner. The root key is encrypted with a passphrase typed twice at a terminal; the
  tool refuses to make or use the root key without a terminal, so no script or agent can sign a
  statement. It never prints a private key, only public keys. `root-key` refuses when
  `deploy/update-keys/root.json` already names a key. _(spec review 2026-12-17, security 2)_
- **UPDATES-02** Every signature covers a label for its kind with the file's exact bytes:
  `mabel-release-key-v1` for a statement, `mabel-update-manifest-v1` for a manifest and
  `mabel-linux-manifest-v1` for the Linux install's own entry (LINUXINSTALL-20).
  So a manifest's signature never verifies as a statement's, nor the other way round. A
  signature file names its key by id (the first 16 hex digits of the sha256 of the raw public
  key). A signature by any other key is refused. The formatter never touches
  `deploy/update-keys/` (`.prettierignore`): reformatting a signed file breaks its signature.

### The release (`.github/workflows/release.yml`, `tools/release-manifest.mjs`)

- **UPDATES-03** The release workflow runs on a `v*` tag of the form `vX.Y.Z` only, and its jobs
  do these things:
  - The build job reads the tag's annotation after fetching the tag object itself
    (`actions/checkout` writes a lightweight tag) and the whole history.
  - A vouch job, after the build and before the signing job, checks out, installs and runs
    nothing but the runner's own tools on the build's files: it fails unless the manifest names
    the zip by its name, size and sha256, then writes the zip's and the manifest's sha256 to its
    summary. Those are the hashes the maintainer compares before approving; the build job
    prints none, since a dependency it ran could print an honest hash beside a changed zip.
    _(code review 2026-12-17 of the rebase, security 1)_
  - The signing job:
    - waits for the vouch job;
    - fails unless the tagged commit is on `main` (a guard against mistakes: see the accepted
      risk);
    - runs in the `release` environment;
    - is the only job that names the `MABEL_RELEASE_KEY` secret;
    - names it in exactly one step. That step has no `uses:` and runs only
      `node tools/release-manifest.mjs sign` on the downloaded files;
    - uses only first-party pinned actions (`actions/checkout`, `actions/download-artifact`),
      downloads the build job's files outside the checkout, and installs nothing (no `yarn`, no
      `npm`, no `setup-node`).
  - No job that can write runs the repo's code.
  - Every action is pinned by its commit (`tests/workflow-pins.test.ts`).
  _(spec review 2026-12-17, correctness 3, 12; security 1, 4)_
- **UPDATES-04** The signer fails loud, and never prints the secret's value, when:
  - the secret is missing or empty (the message names the secret);
  - the secret isn't an ed25519 private key;
  - no root key is built in (`deploy/update-keys/root.json` holds `null`);
  - the committed statement doesn't verify against that root key;
  - the statement names no key, or names another key than the secret's;
  - the statement expires within 30 days (so a release reminds the maintainer to sign a new one
    while the laptops can still check);
  - the downloaded manifest is over 4 MiB;
  - the manifest isn't this checkout's release of the tag: its product, its version (the tag
    must be `v` + `package.json`'s) or its Node (`deploy/windows/node.json`) differ, or it
    names any plugin (PLUGINS-71).
- **UPDATES-05** `update-manifest.json` holds the following, and the builder refuses a zip
  that holds a plugin folder (PLUGINS-71; it held the lock's plugins until #547, (the maintainer, 2026-12-25 and 2026-12-28, #547)):
  - the product (`mabel-windows-tester`);
  - the version: the root `package.json`'s, which the tag must match;
  - the zip's name, size and sha256;
  - every file in the zip, by path, with its size and sha256;
  - the Node pin (version and sha256);
  - the release notes as plain text of at most 4,000 characters, taken from the tag's
    annotation (its subject and body, not a signature block). A lightweight tag, an empty
    message, or one that isn't what `release-notes/<version>.md` says (RELPAGE-11) fails the release.
- **UPDATES-06** The release carries these, and the publish job fails when one is missing:
  - the zip and its `.sha256`;
  - `update-manifest.json` and `update-manifest.json.sig`;
  - `linux-manifest.json` and `linux-manifest.json.sig` (LINUXINSTALL-20);
  - `release-key.json` and `release-key.json.sig`, the committed root-signed statement;
  - the Linux tarball, as before.
- **UPDATES-28** The release workflow rehearses itself: a pull request to `main`, or a push to
  `main`, that changes the release tooling (`release.yml`, `tools/package-*.mjs`,
  `tools/release-manifest.mjs`, the page's `tools/release-page.mjs`, `tools/release-notes.mjs`,
  `tools/release-private.mjs`, `tools/release-draft.mjs`, `tools/gated-tests.mjs`, `tools/secret-patterns.ere` and `release-notes/**`, `tools/remove-after-exit.mjs`, `tools/update-signing.mjs`, `tools/windows-exe.mjs`,
  `deploy/windows/**` with the Node pin, `deploy/update-keys/**`, `plugins.lock.json`, which the
  manifest names, and every file of the repo's those scripts import), or a manual run, runs the build, installer and vouch jobs for real. So a release
  that would break is seen before anyone tags it. _(2026-12-19: v2.4.0 and v2.4.1 failed in
  jobs that had never run)_
  - Only a pushed `v*` tag is a release; the mode is read from the event, never from a job's
    output, which a dependency the build job ran could write. The build job writes the event
    expression out where it decides, rather than reading the workflow's `RELEASE`, which a
    dependency could change for its later steps through `GITHUB_ENV`.
  - A rehearsal runs the same steps as a release but for the tag's: fetching the tag
    object, the `vX.Y.Z`-matches-the-version check, the tag's notes, and the page on GitHub, which a
    rehearsal makes (RELPAGE-12) and doesn't upload. In their place, the
    manifest takes `package.json`'s version and the fixed notes "Rehearsal build: not a
    release." (`release-manifest.mjs build --rehearsal`), and the vouch job names the zip by the
    manifest's version and heads its summary "Rehearsal: not a release". A release still runs
    every tag check.
  - The sign and publish jobs run only on a pushed `v*` tag (their `if:`), so a rehearsal never
    asks for the `release` environment and never sees its secret; nothing else in the workflow
    names the environment or a secret. The workflow has no `pull_request_target` and no
    permissions beyond a release's.
  - A rehearsal uploads only the build's files, as `rehearsal-not-a-release`, kept one day
    (the installer and vouch jobs read them within the run); its installer is built but not
    uploaded. A release's files keep their names.
  - The signer refuses a manifest carrying the rehearsal's notes, so a rehearsal's build can't
    be signed even by a mistake in the workflow.

### The built-in root key (`deploy/update-keys/root.json`, `scripts/bundle-daemon.mjs`)

- **UPDATES-07** The root public key is built into the daemon bundle from
  `deploy/update-keys/root.json`. A file that isn't `{ "publicKey": null }` or a valid
  32-byte ed25519 key in base64 fails the build.

  With `null` (the state until the maintainer makes the key), the build packs and runs, but
  every check is refused before anything is fetched. Settings → Updates says "Updates are off:
  this build has no update key".

  `yarn package:windows` allows a build with no key, so hand-made zips go on as they do today.
  The release workflow refuses one (UPDATES-04): a signed release that could never check the
  next one would strand the tester.

### The updater (`packages/daemon/src/updates/`)

- **UPDATES-08** The updater exists only in the tester's build on Windows and in an install on Linux that updates
  itself, which has its own (LINUXINSTALL-74). Settings shows an Updates section for both, and none elsewhere. What
  follows is Windows': the daemon started by `Mabel.cmd`, with `MABEL_APP_DIR` set to the top folder (holding
  `app\` and `update\`, so no plugin may read either: WINDOWS-07).
  - Settings → Updates has one switch, "Keep Mabel up to date" (UPDATES-36, 40), **on by default**
    (the maintainer, 2027-01-01: "We should assume automatic updates, have on by default, users can
    turn off"; this replaces the off default of 2026-12-17). A saved off stays off, since it may be
    the tester's choice; with nothing saved it is on, or off while the installer's `updates-start-off` is there
    (the same file as LINUXINSTALL-73). While it is off, nothing is fetched and nothing
    is staged unless the tester taps a button.
  - The install's no goes before an older yes: while nothing is saved for Mabel itself and `updates-start-off`
    is there, the plugins' switch is off too, even when `config.json` still holds a yes (an uninstall leaves
    that file, and the install after it has just been told no). The first change in Settings saves both,
    and from then on that counts. Where Mabel has no switch of its own to save, a saved plugins' answer
    wins as before. (the lead, 2027-01-01)
  - The other way round too: while nothing is saved for Mabel itself, a saved no of the plugins (from an install
    that had no updater of its own yet) means Mabel's switch is off. (the lead, 2027-01-01)
  - The section shows:
    - the version the PC runs (UPDATES-40; the page's own version is no longer drawn);
    - when the last check was, and what it found;
    - a staged build's version, even after a later check failed (its notes only with the switch off, UPDATES-41, 42).
  - When the PC doesn't answer, or answers in a form this page doesn't know, the section is
    there and says "Mabel's update status couldn't be read." (a hidden section would read as
    "no updater"). Its text sits on dark plates; a refusal or failure is in the warning colour.

  _(#37: Settings shows "the version the page runs and the one the PC runs"; the default was off
  on the maintainer's brief of 2026-12-17 and is on since 2027-01-01, #1316)_
- **UPDATES-09** With the switch on, the PC checks a minute after each start (and after the
  switch is turned on) and every 24 hours after that, and stages what it finds. A check that
  couldn't finish (GitHub unreachable, the disk) is tried again an hour later. A last check said to be ahead of the clock is due. **Check now** checks once, whatever the switch: with
  the switch on it stages too; with it off it fetches only the statement and the manifest and
  shows "Mabel <version> is available" with its notes, staging nothing (the launcher
  installs whatever is staged, so staging is installing). Two checks never run at once.
  _(spec review 2026-12-17, correctness 9)_
- **UPDATES-10** The updater fetches only these URLs:
  - `https://github.com/mabelguide/mabelguide/releases/latest/download/` followed by
    `release-key.json`, `release-key.json.sig`, `update-manifest.json` or
    `update-manifest.json.sig`;
  - `https://github.com/mabelguide/mabelguide/releases/download/v<version>/Mabel-<version>-windows.zip`
    for the manifest's version;
  - on Linux (LINUXINSTALL-60), `linux-manifest.json` and its signature in the manifest's place, the
    entry's `mabel-<version>.tar.gz`, and a new Node from `https://nodejs.org/dist/`, which may not
    redirect and must match the sha256 in the signed tarball. `linux-manifest.json` may be 64 KiB: it
    carries the release's notes.

  The first request is always to one of those two addresses. It follows at most 5 redirects,
  each over https, and each only to `github.com` under `/mabelguide/mabelguide/releases/` or under
  another owner's releases (UPDATES-29), to `objects.githubusercontent.com` or to
  `release-assets.githubusercontent.com`. Any other target is refused. It refuses:
  - a statement or signature over 4 KiB;
  - a manifest over 4 MiB;
  - a zip larger than the manifest's size, or larger than 512 MiB.

  _(#37 review, finding 7)_
- **UPDATES-11** The checks run in this order. Nothing is used before the check before it
  passes:
  1. The statement is checked against the built-in root key (UPDATES-13). A statement that
     names no key stops the check here, before the manifest is fetched.
  2. The manifest is checked against the release key the statement names.
  3. The manifest is parsed. Its product must be this one.
  4. The zip is downloaded. Its size and sha256 must be the manifest's before it is opened.
  5. The zip's files must be exactly the manifest's: the same paths, sizes and sha256s, and all
     under `Mabel-<version>/`. This is checked in memory, before anything is written. A
     path is refused when it is absolute or holds `..`, a backslash, a colon, a name ending in
     a dot or a space, or a device's name (`NUL`, `COM1.txt`), and when two paths differ only
     in letter case.
  6. `Mabel-<version>/app/` is written into a new folder under `update/`. That folder is
     renamed to `update/next` once it is whole, replacing a staged build only after the new one
     is whole.

  A failed check leaves `update/next` as it was. Settings says which check failed, in the
  core's words. A manifest whose signature fails is fetched once more with its signature before
  it is refused: four separate downloads can straddle a release being published.
  A manifest that is the staged build's (the same sha256) isn't downloaded again; one at or
  below the staged build's version leaves the staged build alone. Half-written folders under
  `update/` are removed when the daemon starts. _(spec review 2026-12-17, correctness 7, 15;
  security 7)_

  _(#37 review, findings 2, 6; revised design, Updates 1)_
- **UPDATES-12** Versions come only from the signed manifest, never from a tag or a release
  name:
  - a manifest at the installed version is "up to date";
  - one below it is refused as "older than the installed version";
  - a staged build at or below the installed version is removed.

  _(#37 review, finding 3)_
- **UPDATES-13** Key statements carry a serial, a release key (or `null`) and an expiry date
  (`notAfter`, at most 400 days after signing):
  - one with a higher serial replaces the one before; its serial and sha256 are kept;
  - one with a lower serial is refused, and so is a different statement with the same serial;
  - one past its `notAfter` (by the laptop's clock) is refused;
  - one that names no key (`"releaseKey": null`) refuses every update until a statement with a
    higher serial names one.

  `signing-keys statement` refuses a serial at or below the one in
  `deploy/update-keys/release-key.json` (and a statement there it can't read), before asking for
  the passphrase, so the maintainer can't sign a statement every laptop would turn away.
  _(code review 2026-12-18, low)_

  So the root key can rotate or revoke the release key without a reinstall. A revocation is
  published by uploading the new statement onto the latest release by hand (docs/signing.md),
  because the signer refuses to sign a release under a statement that names no key.
  _(#37 decision, 2026-12-17; spec review 2026-12-17, correctness 1, security 3, 6)_
- **UPDATES-14** _(Withdrawn by PLUGINS-71, (the maintainer, 2026-12-25 and 2026-12-28, #547): a build holds no plugin, so nothing is
  compared and no release waits for a yes. A plugin's new permissions wait for the player at its own
  update, SETTINGS-95. The text below is what was built until then.)_ The new build isn't staged when
  one of its plugins asks for a permission the
  installed build's copy of that plugin didn't have, or when the build adds a plugin. Instead:
  - Settings lists each such plugin by name, with each permission in the cog's words, under
    "Allow and install".
  - The tester's yes names that manifest (its sha256), and installs exactly that release.
  - A different manifest found since then asks again.
  - With no yes, nothing is staged or installed.

  The installed build's plugins are the record of what the tester accepted: the build they
  unpacked, or the one they said yes to. Permissions are compared by key (`addedPermissions`),
  hidden plugins included. A plugin whose new manifest the running Mabel can't read in
  full (a field it doesn't know, a newer contract) counts as asking for everything, said as
  such. A plugin added by URL that replaces a preset of the same id isn't compared: its own
  updates follow the cog's rules. The yes ("Allow and install") checks again at once, stages
  that release and installs it. _(#37 review, finding 4; spec review 2026-12-17, security 5,
  correctness 11)_
- **UPDATES-15** With the switch on, a staged build installs once no game is being read: the
  daemon stops with exit code 75, and the launcher swaps the builds and starts it. **Install
  now** installs at once, even while a game is being read, because the tester chose it. If
  nothing is staged, it checks and stages first, and installs only what that staged. The
  daemon hands a staged build to the launcher by itself once only: when it starts again on the
  old version, Settings says the install failed, and only Install now tries again. A version
  the tester went back from by hand (running below one installed before, or below one the
  launcher put in place that never got as far as recording itself) isn't staged by itself
  again: only Install now installs it. Install now and a yes given while a daily check runs
  wait for it, then run their own. _(#37: "never while a game is being read";
  review, finding 7: "Install now"; spec review 2026-12-17, correctness 4, 8)_
- **UPDATES-16** The daemon writes only under `update/`, never under `app/`. Before it starts
  the daemon, `Mabel.cmd` does this when `update\next` holds a build:
  1. it removes `update\previous`, and stops (starting the build it has) if that folder is
     still there;
  2. it moves `app` to `update\previous`, trying 30 times a second apart (a build that has
     just exited stays held a few seconds), and stops if it can't;
  3. it moves `update\next` to `app`, trying 30 times. If that fails, it moves
     `update\previous` back to `app`; if that fails too, it says to rename `update\previous`
     to `app` by hand and stops, rather than start a build that isn't there.

  It starts the daemon again only when the daemon exits with code 75 exactly (read once, right
  after it exits), and uses no parenthesised block around a path, so a folder named
  `Mabel-2.4.0 (1)` works. The `windows-launcher` job in `ci.yml` runs the launcher on
  Windows over these cases (`tools/check-windows-launcher.mjs`). _(spec review 2026-12-17,
  correctness 5, 6, 14)_
- _UPDATES-17 (replaced by PLUGINS-102, #1434) In the tester's build, plugins added by URL were never re-read on a timer and
  never installed an update by themselves; now the packaged build checks as Linux does._
- **UPDATES-18** These are the routes:
  - `GET /api/updates`;
  - `POST /api/updates/switch` `{ on }`;
  - `POST /api/updates/check` `{}`;
  - `POST /api/updates/install` `{}`;
  - `POST /api/updates/accept` `{ manifestSha256 }`.

  They answer only Mabel's own page (`fromOwnPage`) on this machine's names
  (`allowsHost`), and their bodies are checked by bounded zod schemas. None takes a URL, a
  path, a version or text. _(#37 review, finding 15)_
- **UPDATES-19** The page shows the release notes only as plain text (no Markdown and no links),
  and only from the signed manifest. What Settings says about a check comes from a closed list
  of outcomes in the core's words, never from text in a download. A check that failed for a
  reason other than the network or a refused write says it failed inside Mabel, and the
  window says why. _(#37 review, finding 6)_
- **UPDATES-20** A missing `update/state.json` is the first start: the switch is as UPDATES-08 says, no serial seen.
  One that is there but can't be read refuses every check and install, and Settings says
  "Updates are off: the update record can't be read", and the switch reads as off. It is never reset by itself
  (`fail-loud.md`), and a build waiting in `update/next` is removed, since the launcher would
  swap it in with no record of it. A record the disk refuses to write (at the start, after a
  check, or when handing a build over) never stops Mabel: the check or hand-over ends as
  "couldn't be written to this PC's disk", and nothing is restarted. _(code review 2026-12-17 of
  the rebase, fail-loud 1, 2; correctness 1)_ It is written to a new file and renamed over the old, so a power cut leaves
  the old or the new. _(spec review 2026-12-17, correctness 10)_

- **UPDATES-23** Turning the switch off means nothing installs. A build staged in `update/next`
  is removed, and the record stops naming it, so the launcher has nothing to swap in at the next
  start. Settings then says "Updates are off, so the downloaded Mabel <version> was
  discarded. Nothing will install." Whatever is in `update/next` goes, even a build the record
  doesn't name (a check whose record write failed after staging). A daily check running when
  the switch goes off downloads and stages nothing more, and leaves "discarded" in place.

  The build is taken out of `update/next` in one rename, so a removal stopped half-way never
  leaves part of a build there. If that rename is refused (a file held open), nothing changes:
  the switch stays on and Settings shows the error. If the record can't be written after the
  rename, the build is gone and the error is shown; nothing is handed to the launcher. A
  discarded build the disk won't delete at once is removed at a later start, without stopping
  that start. Install now and a yes are the tester's own taps, so they still stage and install
  with the switch off. _(code review 2026-12-18, low; its review, fail-loud 1, 2, correctness
  1-3)_

### A build that doesn't start is put back (UPDATES-21, 24..27)

The launcher puts it back, not the new build and not a tray or supervisor: `Mabel.cmd` is
the old code that is still running (it sits outside `app`, and no update changes it), and it
sees the new build's process end whatever that build does. The new build is the release key's
build, checked by UPDATES-11 before it was staged; what's guarded against here is a build that's
broken, not one that's hostile. So the signal that a start worked is the new build's own, and
its absence is a failure: a build too broken to clear the mark is put back.

- **UPDATES-21** The launcher puts back a build that doesn't start:
  - **A trial.** Before it moves anything for a swap (UPDATES-16), the launcher writes
    `update\trial`; a mark it can't write leaves the update waiting, since a build swapped in
    unmarked couldn't be put back. A swap that doesn't happen removes the mark again. The same
    swap drops an `update\put-back` an earlier put back left (the build put back had its start
    to record it). Only the new build's daemon removes the mark, once it answers (UPDATES-24).
  - **"Doesn't start"** means the build's process ended, with any exit code (75 and 0
    included), while `update\trial` is still there. There is no time limit, so a start slowed
    by a loaded laptop, however long it takes, is never taken for a failure. A build that hangs
    before it answers is put back when its process ends, however it ends (Task Manager, a
    sign-out); the launcher never kills it.
  - **Putting back**, each step as UPDATES-16's swap: it removes an `update\failed` left from
    before; it moves `app` to `update\failed` and `update\previous` to `app`, each tried 30
    times a second apart (the build that failed has only just exited, and `app` stayed held
    past 3 tries on a CI runner on 2026-12-19); it writes `update\put-back`, then removes
    `update\trial`. It says in `Mabel.log` "The update didn't start (exit code N, <date
    and time>)." and "The build before it was put back.", and starts the build now in `app`,
    which is no trial.
  - **A start that finds `update\trial`** (the launcher itself was stopped during a trial: the
    laptop shut down or signed out) puts back the same way before it starts anything. With no
    `update\previous` there is nothing to put back: the mark is removed and the log says so.
    A double-click that finds a mark starts the hidden copy at once, without asking `app`'s
    build whether Mabel runs (TRAY-14), since that build may be the one that can't start;
    and with `app` already moved aside (a power cut mid put back) it finishes the put back
    rather than saying `app` is missing.
  - **When a step fails:** if `app` can't be moved aside, nothing starts, the log says so, and
    `update\trial` stays for the next start to try again. If `update\previous` can't be moved
    to `app`, the log says to rename `update\previous` to `app` by hand, and nothing starts;
    the next double-click says the same (`noapp`). A mark the launcher can't remove after
    putting back stops it there, saying so, rather than take every later stop (Quit included)
    for another failed start.
  - **What it touches:** only `app`, `update\previous`, `update\failed` and the two marks, by
    names written in the launcher. No path comes from a file, the network or a build. The only
    build it starts after putting back is the one that ran before the update, from `app`; it
    runs nothing from `update\`.
- **UPDATES-24** The tester's daemon, once it listens, asks its own `/healthz` on `127.0.0.1`.
  When that answers 200 it removes `update\trial`; none there is the ordinary start, and the
  daemon asks nothing. An answer that doesn't come is asked for again every 5 seconds while the
  daemon runs; each new reason is logged once. A mark the disk won't remove is tried again
  every 5 seconds while the daemon runs, said once as "update\trial couldn't be removed, tried
  again every 5 s; until it goes, Mabel will put the build before it back when it stops",
  and never stops Mabel.
- **UPDATES-25** The build put back records it at its start, from `update\put-back`:
  - The version that didn't start is the staged build the record names, when it's above the
    running one; else the newest version that ever ran here, when that's above it (it recorded
    itself, then stopped before it answered). It is held (`holdThrough`, which only rises), so no
    check stages it by itself again (UPDATES-15). Only Install now, or a yes to its plugins,
    installs it. A later version installs by itself as before.
  - If the record names no version above the running one (a build staged when the record
    couldn't be written, UPDATES-20 and 23), the Updates switch is turned off and anything in
    `update\next` is removed, so nothing installs by itself. Turning the switch on again clears
    the words that say it was turned off.
  - `update\put-back` is removed only after the record is written; a record the disk won't
    write leaves it, for the next start to try again, while this run keeps the hold it found.
    A note still there at a later start, already recorded, isn't recorded again. Then
    `update\failed` is removed; a refusal is logged and it's tried again at a later start.
  - A put-back build reads the record the build that didn't start may have written. So a change
    to `state.json`'s shape keeps it readable by the release before it; otherwise the put-back
    build finds the record unreadable (UPDATES-20) and updates stay off until the tester looks.
    A test lists the record's fields and outcome kinds, so changing them is a choice made with
    this in mind.
- **UPDATES-26** Settings → Updates says so, in the warning colour, with the badge "Put back" (the words are
  UPDATES-43's, since 2027-01-01, #1316):
  - "Mabel <version> didn't start, so Mabel <installed> was put back. It won't install
    by itself again." and **Try again**.
  - With no version to name (the switch turned off): "An update didn't start, so Mabel <installed> was
    put back. Updates were turned off so it doesn't install again." No Try again: there is no version to try.

  It stays, whichever way the switch is, while a check (the daily one, or Check now) finds that version,
  an older one or the installed one, and over a check that couldn't finish: that one's own sentence
  (UPDATES-43) stands under it, the check is tried again hourly, and Try again stays. A refusal is said in
  its place until the next good check. A newer version found replaces it, Try again starts the install,
  and a newer version installed by hand clears it. _(until 2027-01-02 a failed check, or Check now with
  the switch off, replaced it, and the next check then said "Mabel <version> is available." with the
  switch on and nothing to press)_ The tray's status line names the game only (TRAY-04), so it says
  nothing of updates. The README says what the message means and what Try again does.
- **UPDATES-27** The `windows-launcher` job runs the launcher over these cases
  (`tools/check-windows-launcher.mjs`): a staged build that exits at once is put back, with
  `update\put-back` written, `update\trial` gone and the build that failed in `update\failed`,
  and the next start runs the build before; one that clears its mark and then exits stays,
  and an old put-back note goes with the swap; a build that exits 75 before clearing its mark
  is put back, not started again; a start that finds a mark puts back before it starts, and
  one with no `update\previous` only removes it; an `app` that can't be moved aside starts
  nothing and keeps the mark; a build before that can't be moved back starts nothing, and the
  next start finishes the put back. The `windows` job's live installer test
  (`tests/windows-installer.test.ts`) installs Mabel, stages a build that exits at once,
  and checks the real launcher puts it back and the real daemon records it, then that the next
  start runs the version installed; then it stages a copy of the installed build, and checks
  the real daemon ends its trial and the copy stays.

### The Apps list's version (#1477)

Setup writes the Apps list entry's `DisplayVersion` once; an update swaps the build in without
Setup, so the entry kept the version first installed (2.5.0 after the run updated to 2.6.0).

- **UPDATES-37** Once an update's first start is confirmed (UPDATES-24), the running Mabel writes
  its own version as `DisplayVersion` of the installer's Apps list entry
  (`HKCU\...\Uninstall\{AppId}_is1`, the AppId of `Mabel.iss`), through `reg.exe` started by its full path
  in `%SystemRoot%\System32` (no usable `SystemRoot`: nothing written). It writes only when this folder holds Inno's
  record naming Mabel (`installIn`, the same test the uninstaller uses) and the entry's
  `Inno Setup: App Path` is this Mabel's own folder, compared in a form that survives the console's
  code page (an accent in the Windows name changes nothing); a zip's Mabel, or a copy in another
  folder, leaves it alone, and it doesn't write when the entry already says the version. A write that fails is logged and
  changes nothing else. The tests never touch the registry: the entry is passed in.
- **UPDATES-38** A build that doesn't start is put back (UPDATES-21, 25) and never confirms, so
  the Apps list keeps the older number, which is the version that runs. A start with no update
  writes nothing. The `windows` job's live installer test (UPDATES-27) holds both: after the
  staged build that fails, the entry still says the installed version; after the staged copy
  that starts, it says the version that runs, even when the entry was set to another.

### A moved repository

When the repositories move to a GitHub organisation, GitHub redirects the old release address to
the new one. An installed copy keeps updating without knowing the new owner's name, because what
makes an update ours is the signature (UPDATES-11, UPDATES-13), never the address. _(#897)_

- **UPDATES-29** A redirect from the core's own release address (UPDATES-10) may lead to
  `https://github.com/<owner>/<repo>/releases/...`, where `<owner>` and `<repo>` are plain GitHub
  names (UPDATES-34). The first request is still to the core's own address only, and the asset
  hosts stay the two UPDATES-10 names.
- **UPDATES-30** A redirect to anything else is refused, and not requested: another page on
  `github.com` (`/<owner>/<repo>/issues`, `/login`, a `releases` that is not a whole path
  segment), another host (including `github.com.evil.test`), `http`, a port, a user name or
  password in the address.
- **UPDATES-31** Files fetched from the new address are used only when the signatures hold
  (UPDATES-11): files signed by any key but the root key's and the release key it names are
  refused, and the installed version stays.
- **UPDATES-32** An older version, or one with an older statement, offered at the new address is
  refused, as at the old one (UPDATES-12).
- **UPDATES-33** Every hop of a redirect chain is checked on its own: a second hop from the new
  owner's address to another owner's releases is followed only if it fits UPDATES-29 and
  UPDATES-30. A chain over 5 redirects, or a loop, is refused as before.
- **UPDATES-34** A plain owner name is 1 to 39 letters, digits or `-`; a plain repository name
  is 1 to 100 letters, digits, `-`, `_` or `.`, and not `.` or `..`. A path holding `..`, an encoded slash or dot (`%2f`, `%5c`, `%2e`) or a backslash
  is refused.
- **UPDATES-35** The build carries the lowest key statement it accepts (`packages/daemon/src/updates/statement-floor.json`: a serial and the sha256 of the statement at that serial), so an install that has seen no statement yet still refuses an older one:
  - a statement below the floor's serial is refused, before the manifest is fetched;
  - one at the floor's serial with another sha256 is refused;
  - the pinned statement at the floor is taken, and so is a higher serial, which then raises what the install has seen;
  - an install that has seen a newer statement keeps refusing older ones (UPDATES-13);
  - the updater is given the floor (the signed plugin list that once shared it is gone, PLUGINS-107);
  - the floor is raised by hand, in the change that makes a new statement, and is exactly the statement in `deploy/update-keys/release-key.json`, its serial and its sha256 (a test fails when either differs: a floor above it, or a mistyped sha256, would make every install of the build refuse its updates).
  _(the lead's audit of 2026-12-31)_
- **UPDATES-39** The version that runs can say what is new in it: `GET /api/updates` has
  `installedNotes`, the notes of its own signed manifest, kept from the look that found it (and, for an
  install by hand, from its first look). Only the last release's notes are kept, in `release-notes.json`
  beside the key statement's record, never in `state.json`: a Mabel put back after a failed update would
  refuse a field it doesn't know. With none known the field is left out, and a file that can't be read or
  written is said in the log and stops no update. _(the maintainer, 2027-01-01)_

- **UPDATES-36** **One switch and one Check now, for Mabel and its plugins** (the lead's reading of the
  maintainer's 2027-01-01: "We should assume automatic updates, have on by default, users can turn
  off"). `POST /api/updates/switch` saves the answer for both, on as well as
  off, each time: Mabel's own in `update/state.json` (on Linux `updates.json`, LINUXINSTALL-74) and the plugins' in `config.json`
  (`checkForPluginUpdates`), so neither is left to be decided by what the other found saved or by a default.
  `POST /api/updates/check` asks Mabel's release and every plugin's link once each, whatever the switch says.
  Where Mabel has no updater (neither the tester build nor a Linux install that updates itself) or no update key, the same two requests reach the
  plugins alone and answer 200; install and the yes are still refused (404, 409). `GET /api/updates` gives
  the plugins' part everywhere: the switch they follow, when the last check ended and succeeded, and how it
  failed, as one of a closed list. With no answer saved for the plugins they follow the updater's saved
  answer (a saved off stays off for both), and with neither, they are on, or off
  while the installer's `updates-start-off` is there (LINUXINSTALL-73). Mabel's own record there but
  not to be read turns nothing on: only a yes saved for the plugins keeps theirs on, and not where
  `updates-start-off` is. It stays so until the record is repaired (the lead, 2027-01-01). Turning the switch on asks
  nothing at once: the plugins' next hourly look asks when a check is due (a day after the last), and
  Check now asks whenever the player wants. A check whose time the disk refuses to save still counts
  until Mabel stops: the plugins are asked once a day, not each hour. `config.json` is replaced whole (`replace-file.ts`), never
  written in place, so a power cut leaves the old file or the new one.

### Settings → Updates: the page (#1316; the maintainer approved the drawing on 2027-01-01, with one change: "you
have automatic updates on, but still show whats in the new version + an install button")

- **UPDATES-40** The page has one switch, "Keep Mabel up to date" (it sets Mabel's and the plugins', UPDATES-36), and
  then, in this order: Mabel's part whole ("Mabel <installed>", its sentence, its notes, its button), **Plugins**
  (the heading is left out when no plugin has been checked), **Last checked** and **Check now**, the only button
  that is always there. The page is there whenever `GET /api/updates` answers: without an updater of its own (or
  with no key, or an unreadable record) it holds the switch, the plugins' part and Check now, which reach the plugins
  alone; a Linux PC with no updater adds "Run the install line to update Mabel." with **Copy** (the line
  `curl -fsSL …/<page's version>/deploy/linux/install.sh | sh`, LINUXINSTALL-53). Words: "Up to date.", "Not
  checked yet.", "Checking…", "Last checked <date>." A device that may not change Mabel (PAIRING-16) sees the
  switch as it is, disabled, and no button, and is told why.
- **UPDATES-41** **Switch on: nothing to press, and no notes beforehand, ever.** A new Mabel found shows no "What's
  new" and no Install, in any state. While a game is read, just after one, or when Mabel can't tell: "Mabel 2.7.0
  installs once you stop playing." (one sentence; the same with a staged build on Windows). While it installs:
  "Mabel 2.7.0 is installing. This page comes back by itself." Found with no game, it installs by itself and the
  page comes back on the new version; Check now does the same at once. The exceptions are UPDATES-43's, and on
  Windows a version that is held back (UPDATES-15, 25) where the sentence of why is gone: "Mabel 2.7.0 is
  available." with **Try again**, never Install (the lead, 2027-01-02, #1544). A version found while the
  switch was off is no longer said once it is on: the next check installs it.
- **UPDATES-42** **Switch off: the player decides.** Check now finding one says "Mabel 2.7.0 is available.", then
  "What's new in 2.7.0" (none when the notes are empty), then **Install**. What's new is a button that opens and shuts
  the notes under it, a row like Help's (SETTINGS-846) and shut at first wherever it stands (UPDATES-44), so Install,
  the plugins' part and Check now are in reach. Opened, they are plain text (UPDATES-19) in the form of the tag's message
  (RELPAGE-11): its first line and "Do this first: …" are paragraphs, a line that is a name and a colon is a small
  heading, without the colon, and "- " begins a bullet; any other line is a paragraph, so none is ever dropped. _(a walk of 2.7.0 on a
  fresh Linux install, 2027-01-02: some 55 lines stood open, the headings among them drawn as bullets, over
  "Needs your yes" and Check now)_ Pressed, the sentence says where it is ("Mabel 2.7.0 is installing. This page comes back by itself."
  with Install greyed; while the updater has not taken it yet, "Asking the updater…" beside the greyed Install).
  Where the switch went off while the updater fetched it (`switched-off`: nothing was installed), the page says
  just "Mabel 2.7.0 is available." with Install, and no sentence of its own.
- **UPDATES-43** **A version that did not install, either way the switch is:** the warning colour, the sentence and
  **Try again** (the version is in the sentence, not in the button): "Mabel 2.7.0 didn't install. You still have
  2.6.0." (it failed or was interrupted); "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It won't install by itself
  again." (put back, held); "The updater didn't start." (asked for and not taken in 30 s, Linux); "Mabel 2.7.0 only
  installed in part. Run the install line again to repair it." with **Copy** and no Try again. A newer version found
  replaces the sentence about an older one. A refusal is "Update refused: <reason>. Nothing was installed." The
  only buttons are Check now and, when it is the player's turn, one more. On Linux a failed or refused install
  is forgotten after a later check, or when the version that runs is not the one that made it, and a failed one
  with a version found has Try again; the words for a put-back that crashed, went unanswered or was silent are
  LINUXINSTALL-71's. On Windows "didn't install" stays, with Try again, while that build waits: after the first check, a
  check that finds it again, one that finds nothing newer and one that couldn't reach GitHub. A newer version or a
  refusal is said in its place; where a newer one is offered, Install installs that one, never the older one that
  waits. A check that couldn't finish has its own sentence under it, and no sentence says that the build
  installs once you stop playing: nothing but Try again or the next start tries it. When the player's own
  Install or Try again comes to nothing (no network, a disk that refuses), why is said in its place until the
  next check. Try again, and that version running, clear it; the switch turned off discards that build and says so.
  A check that failed says on Windows, alone or under either sentence: "The check couldn't reach GitHub. It
  tries again later.", and with the switch off, where nothing tries by itself, "Press Check now to try
  again." in place of its last sentence (the same for a failure inside Mabel); "The update couldn't be
  written to the disk. Press Check now to try again."
- **UPDATES-44** After an update, under "Mabel 2.7.0" and "Up to date.", "What's new in 2.7.0" stands with
  `installedNotes` (UPDATES-39), with the switch on or off, the same button, shut at first (UPDATES-42); with none it is left
  out. Shut, it asks nothing of a player who has just installed Mabel: the page can't tell them from one who updated,
  and "Do this first" is for the latter (the same walk). It stays open while the page asks the PC again.
  "It was 2.6.0" is not said.
  While a check runs (Check now, "Checking…") or after one failed, the notes the page was showing stay as they were,
  open or shut and the same version's: they are not shut, and not swapped for the other version's for a moment (the
  one found, with the switch off, for the one that runs) until the answer is in (#1677). The space round the card is
  10 px above and below, whichever other rule of the Help card is loaded after it. Held by: `UpdatesSection.test.tsx`
  and `tools/ui-check-update-notes.mjs`.
- **UPDATES-45** **Plugins.** A line for what the PC sends: "2 updates install tomorrow." (switch on, each waiting a
  day, PLUGINS-101), "1 update needs your yes." with the plugin's row ("Needs your yes"), "N updates are available.", "1
  plugin couldn't be checked." in the warning colour with its row ("Not checked"), "All up to date." A plugin that needs
  nobody has no row. A check that failed for a reason the list does not name is the PC's own sentence for it
  (`PLUGIN_CHECK_FAILURE_WORDS`, the same sentences as the plugin's own page), never a plugin's or a server's text.
- **UPDATES-48** The plugins' part says nothing, and has no heading, until the plugin list has arrived, and never says
  "All up to date." while it could not be read: an empty list that is known says it, one that is not there does not
  (a Windows run read the page as soon as it opened and said it over a plugin waiting for its yes, 2027-01-01, #1536).
- **UPDATES-46** The page asks again every 2 s while a check runs or an update installs, so it comes back by itself;
  an answer older than one already shown is dropped (a failure too: a lost read older than an answer taken says nothing),
  and a lost answer leaves what was shown with "Mabel's update status couldn't be read." until the next one. With the
  page open it also asks every 30 s and again when the link returns, and while an update installs a lost answer is
  held for 10 minutes before the page says it couldn't be read. When the plugins' switch and Mabel's disagree, or the
  plugins' can't be read, the page says so in one line.
- **UPDATES-47** No sentence on the page says "PC" (a Steam Deck's owner does not think of one), and on Linux none says
  `update\state.json` or that Mabel's window says why. The words Linux has for what the updater did are
  LINUXINSTALL-71's.

### Not built yet

- _UPDATES-22 (not built: #23) The installer is signed for SmartScreen (Authenticode). That
  signature is for Windows' prompt only, never for the updater's check._

## Moving the first tester to this layout

The tester's zip from before this change has no `app\` and no updater. They unpack the new zip
by hand once, and run `Setup-Mabel.ps1` again so the phone rule names `app\Mabel.exe`.
The launcher, the setup script and the README are never updated by an update: a change to them
needs a new zip by hand, said in its release notes.

## What the maintainer does once (`docs/signing.md`)

1. Make the root key on your own machine, outside the repo, at a terminal (it asks for a
   passphrase twice): `node tools/signing-keys.mjs root-key ~/.mabel-keys/root.key`.
   Commit the `deploy/update-keys/root.json` it writes (the public key). Back the key file up
   offline, with its passphrase kept apart.
2. Make the release key: `node tools/signing-keys.mjs release-key ~/.mabel-keys/release.key`
   (it prints the public key).
3. Sign the statement: `node tools/signing-keys.mjs statement --root ~/.mabel-keys/root.key
   --release <the printed public key> --serial 1` (it asks for the passphrase). Commit
   `deploy/update-keys/release-key.json` and `.sig`. Sign a new one (the next serial, the same
   key) before it expires: a release fails when it has under 30 days left.
4. Create the `release` environment in the repo's settings:
   - a required reviewer: yourself (not optional: it is the check a rewritten workflow can't
     remove), with "prevent self-review" off since you are the only maintainer;
   - deployment branches and tags limited to the tag rule `v*`.
   And a tag ruleset (Settings → Rules → Rulesets → New tag ruleset) on `v*` that restricts
   creation, update and deletion to you.
5. Set the secret in that environment, from the key file, so it never shows on screen:
   `gh secret set MABEL_RELEASE_KEY --env release < ~/.mabel-keys/release.key`.
   Then delete the release key file, or keep it offline.

To revoke the release key (it leaked): sign a statement with the next serial naming a new
release key (or `--release none`), commit it, set the new secret, and upload the statement onto
the latest release at once, so laptops see it before the next tag:
`gh release upload <latest tag> deploy/update-keys/release-key.json deploy/update-keys/release-key.json.sig --clobber`.
