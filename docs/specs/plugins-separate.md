# Our plugins leave the core (#547, with #36's SETTINGS-99 and SETTINGS-100)

Design only: nothing here is built, so every criterion is italic (`docs/specs/README.md`). Ids are
`PLUGINS-01` onward.

## Decided

**Decided (the maintainer, 2026-12-25, #547):**

- "**One system, one system for updates.** Any one plugin can be updated in isolation, Doom for
  example."
- "**Our plugins aren't bundled.** The installer has GameSlate download them, separately from the
  core, and they are treated like any other plugin." (This returns to the decision of 2026-12-15
  in #36.)
- "**Recommended installs them all.** Advanced can turn each one off, down to a barebones install,
  on Windows and Linux."
- "**No going back a version.** This replaces the kept previous version and its rollback."
- "**A plugin can be removed and installed again**, at whatever version is then published."
- "**A 'Check now' button** for plugins too."
- Proposed in the ticket, and taken into this design by the review of 2026-12-28 (not yet the
  maintainer's own words): "our updates come from a list we
  sign, separate from the GameSlate release", "new permissions always wait for a yes", "no update
  installs while its game runs", and "a new version that won't load is dropped and the working one
  kept, automatically, with no button".

**Decided (the maintainer, 2026-12-28):** "treat our plugins like any other, just pre-installed (can
choose not to install at installer time)", and it comes before the first public release, so the
ticket's "the next release can still bundle them" no longer holds.

This replaces SETTINGS-99 and SETTINGS-100 (not built, `settings.md`) and changes SETTINGS-93, 95
and UPDATES-17 (see PLUGINS-09, 14 to 24).

## The smallest version that does what was decided

Most of the install path exists. A known plugin is installed from the core's own index already: the
index is `packages/daemon/src/install/known-plugins.json`, made from `plugins.lock.json`
(SETTINGS-86 to 88); `PluginInstaller.installKnown` (`install/installer.ts:214`) fetches exactly the
pinned zip, checks its sha256 against the index (`fetch-plugin.ts:256-269`), installs it through the
one install path (`installer.ts` `activate`, 402-) and records it as `kind: 'index'`
(`install-state.ts:54`). Remove and "Update to <version>" for an index install exist (SETTINGS-95,
96). So the first version is:

1. The release stops carrying plugin folders (PLUGINS-01).
2. The installers, on Windows and Linux, record which plugins (default all, down to none) in one
   small file (PLUGINS-03 to 05, 27).
3. The daemon installs what that file names through `installKnown`, retrying a few times while the
   network comes up (PLUGINS-06, 25), and keeps one record of the choice (PLUGINS-26).
4. A signed plugin list, outside the core, lets any one plugin update alone (PLUGINS-14 to 24). It
   is part of this version: "any one plugin can be updated in isolation" is decided.
5. A new version that won't load is dropped and the working one kept, by itself (PLUGINS-09); there
   is no rollback.
6. A bundled copy left from before is replaced without a gap (PLUGINS-11 to 13).

## What the code does today (checked on `origin/main`, 2026-12-28)

- The bundled plugins are fetched at build time into `dist/plugins/<id>/` by `yarn build`
  (`package.json:13`, `scripts/fetch-presets.mjs:20-52`), each release checked against
  `plugins.lock.json`'s sha256.
- They go into the Windows zip as `app/plugins` (`tools/package-windows-tester.mjs:32`) and the Linux
  tarball as `plugins` (`tools/package-release.mjs:20`), so the signed manifest vouches for them
  file by file (UPDATES-05: "the zip's plugin folders are exactly the lock's ids at the lock's
  versions").
- The daemon reads plugin folders in this order, later folders winning: `<bundle>/plugins`,
  `<dataDir>/plugins`, the install folder `<installed>/plugins`, then `GAMESLATE_PLUGINS_DIR`
  (`config/daemon-paths.ts:41-48`). A folder from the first two is a "preset"; a preset can be
  hidden, not removed (`installer.ts:272-282`, `plugins/loader.ts:87, 300`).
- An update replaces `app/` whole (UPDATES-16), so presets in `app/plugins` move with the build; the
  updater compares their permissions with the incoming build's (`updates/updater.ts:414`,
  UPDATES-14: "or when the build adds a plugin").
- An index install is never checked for updates and keeps no earlier version (SETTINGS-93). Its
  `url` holds the version, so `activate` does not keep the replaced copy: it keeps one only
  `was.url === source.url` (`installer.ts` `previous:` in `activate`).
- The maintainer's gaming PC has presets in `<dataDir>/plugins`, put there by
  `tools/deploy-chimeraos.mjs:44` and `tools/deploy-plugins.mjs`, including unreleased builds
  (`GAMESLATE_LOCAL_PLUGINS`, `tools/local-plugins.mjs`).
- The installer is `deploy/windows/GameSlate.iss`: Install, or Advanced install (location and a
  desktop icon, INSTALLER-02, 03); its `[Files]` takes the whole zip folder (`GameSlate.iss:58-62`).

## Security design (`.claude/rules/security-design.md`)

Every field that goes out, who controls it, who receives it. A plugin is hostile: its code never
runs before the player's install, and the words it writes are shown as text only. The receiver of
a request may be the plugin's author: GitHub tells the owner of a repository how often a release
file was downloaded, not by whom.

| What goes out | Who controls it | Who receives it, through what |
|---|---|---|
| The installer's choice: plugin ids, in `plugins-wanted.json` beside the install (never sent) | the player, on the installer's Plugins page, the one-line command's list, and the core's list of ids | the daemon on the same PC, read from disk; an id the index does not hold is refused (PLUGINS-27); nothing leaves |
| The installers' own requests | none new: the installers fetch no plugin and run no plugin code (PLUGINS-04); the Linux stub's own requests are `linux-install.md`'s | nobody |
| A plugin zip request: a GET of `https://github.com/<repo>/releases/download/v<version>/<id>-<version>.zip` with no query, cookie, referrer or body, once per plugin installed or updated, repeated at most five times after a network failure (PLUGINS-25) | the core: the URL is read from its own index or from the verified list (same shape, SETTINGS-87); the player's choice decides which | github.com over https; its redirects (5 at most, each https, github.com, `objects.githubusercontent.com` or `release-assets.githubusercontent.com` only) go on to a signed CDN address (`fetch-plugin.ts:246-252, 256`; SETTINGS-91) |
| **The plugin list request:** GETs of `https://github.com/Ryandev/gameslate/releases/download/plugin-list/plugin-list.json`, its `.sig`, and the statement `release-key.json` and its `.sig` from the same release; no query, cookie, referrer or body | the core: four fixed URLs; the player's asking decides when (PLUGINS-21) | github.com, redirects as above; the repository's owner sees how many times the files were downloaded, not by whom |
| The request's headers | the core: none are set (`install/public-host.ts:114` passes only the redirect mode and a timeout), so Node's own defaults go out | the same |
| The PC's IP address, the time, TLS client details, the DNS question for the host | the network and the PC | the same, and the resolver |
| That a GameSlate was installed, or asked for a list (a download count rises) | the player's choice and asking | the repository's owner, as a number; for a plugin zip that is the plugin's author, who learns that a copy was fetched and when, not by whom |
| What the list says, as it reaches the PC: ids, versions, URLs, sha256, sizes, and each plugin's manifest copy (its name, its games' names, its permission keys and labels) | the maintainer, through the signing job; the **manifest copy's words are the plugin's** (hostile text) | the daemon, which checks them (PLUGINS-15), and then the player, as plain text of at most 120 characters, never as markup |
| The reason a plugin or the list was not used (a closed list of outcomes in the core's words, PLUGINS-22, around the network's own words) | the core | the screens that may see Settings (a paired device or the PC), at the plugin or at the list |
| `installed.json` (`kind: 'index'`, URL, sha256, accepted permissions, the choice, PLUGINS-26) and `plugin-list-state.json` (the highest `sequence` seen, its sha256, the statement's serial, the time it was fetched) and the last verified `plugin-list.json` | the daemon | itself; never sent anywhere |
| Nothing else: no game, path, build, image hash, save data, installed-plugin list, device name or PC name | - | - |

Assumptions applied: every sha256 that leads to a zip is the core's (from the index in the signed
build, UPDATES-11) or the signed list's (PLUGINS-14 to 16), so a changed release file, a swapped CDN
file or a hostile redirect is refused by the hash before the zip is opened; the zip's own manifest
must be the id and version named and its permissions exactly those shown (SETTINGS-92); a plugin
that fails to load is put back (`installer.ts` `undoSwapIn`); the plugin's author cannot add a URL,
a field or an update channel to an index install (no manifest URL is kept, SETTINGS-93): the
author's only power is to publish a release the maintainer then pins and signs. Nothing from a list
that fails a check is used, and a failed list never lowers what the core's own index allows.

## Criteria

### The release

- _PLUGINS-01 (not built: #547) The Windows zip, the Windows installer and the Linux tarball hold
  no plugin folder, and the loader's first folder (`<bundle>/plugins`) is no longer read for
  presets. The signed manifest names no plugin files (UPDATES-05's plugin line goes), and
  UPDATES-14's "or when the build adds a plugin" and UPDATES-11 step 6 go with them: a plugin the
  build carries no longer exists. Replaces SETTINGS-99. (the maintainer, 2026-12-25 and 2026-12-28,
  #547)_
- _PLUGINS-02 (not built: #547) The core still carries the index (SETTINGS-86 to 88) as its floor,
  and a test fails when an index entry has no sha256, a URL of another shape (SETTINGS-87) or no
  `size`, so every plugin the installer offers can be checked before it is opened. (the
  maintainer, 2026-12-25, #547; design answer Q6)_

### The installers

- _PLUGINS-03 (not built: #547) Install (the default button, INSTALLER-02) adds every plugin the
  index holds, with no question, and the welcome page says so in one line: "Install also adds
  GameSlate's game plugins; Advanced install lets you leave some out, and you can see what each may
  do in Settings → Plugins." Choosing Install is the yes to those plugins' permissions, as
  unpacking the build was for a bundled plugin (UPDATES-14's "the build they unpacked"); the first
  "Read this game?" question of a game still stands. (the maintainer, 2026-12-25 and 2026-12-28,
  #547; design answer Q3)_
- _PLUGINS-04 (not built: #547) Advanced install gains a Plugins page after the desktop-icon page:
  one tickbox per plugin, all ticked, each with the plugin's name, its games and its permissions in
  the core's words (the same lines SETTINGS-90 shows), and "Select none" / "Select all". Leaving
  every box unticked is allowed: a barebones install. The page is made at build time from the
  index: the installer fetches nothing, so it works offline and holds no plugin code. (the
  maintainer, 2026-12-25, #547)_
- _PLUGINS-05 (not built: #547) Finishing the install writes `plugins-wanted.json` beside the
  install's top folder (outside `app\`, which an update replaces, UPDATES-16): `{"ids": [...]}`, the
  ticked ids, an empty list for none. A silent install (`/SILENT`) writes all unless it is given
  `/PLUGINS=<ids, comma separated>` or `/PLUGINS=none`, which PLUGINS-27 checks. The uninstaller
  removes it with the install's folder (INSTALLER-07). (the maintainer, 2026-12-25, #547)_
- _PLUGINS-27 (not built: #547) On Linux the one-line command takes the same choice, with the default
  still all and no question: `... | sh -s -- --plugins n64,idtech1` for a named list, `--plugins
  none` for a barebones install (or the environment variable `GAMESLATE_PLUGINS`, `none` or a
  comma-separated list, read by the stub). It writes `<dataDir>/plugins-wanted.json`, as PLUGINS-05.
  Every id is checked against the index's ids (the same check on Windows' `/PLUGINS=`): an id the
  index does not hold stops the install before anything is written, with the ids it does hold in
  the message. (the maintainer, 2026-12-25, #547)_

### First start and the player's choice

- _PLUGINS-06 (not built: #547) At its first start the daemon installs each id of the choice that
  the index holds and nothing loads, through `installKnown`: one GET of the pinned zip each, one at
  a time, the sha256 checked, the manifest's id, version and permissions checked (SETTINGS-91, 92).
  An id is dropped from what is wanted when installed, and kept, with its reason shown at the
  plugin (SETTINGS-97), when it fails. A hash or manifest mismatch is not retried by itself; a
  network failure is (PLUGINS-25). (the maintainer, 2026-12-25, #547)_
- _PLUGINS-25 (not built: #547) A PC often starts before its Wi-Fi is up, so a first start that
  finds no network is not final: while the daemon runs, a wanted plugin that failed on the network is
  tried again after 15 seconds, then 1, 5 and 15 minutes, then 1 hour, and no more (five retries; a
  later GameSlate start begins again), each wait counted on the monotonic clock
  (`@gameslate/sources`' `monotonicMs`), never the wall clock. A failed plugin shows "Try again",
  which tries it at once and starts its waits over. These retries finish an install the player
  chose; they are not a check for updates and add no timer to the tester's build (UPDATES-17). While
  any wanted plugin is not installed yet, the first-run page says "GameSlate's game plugins are on
  their way" where it would say "No game streaming", and the Plugins page says which are waiting
  and why. (the maintainer, 2026-12-25, #547; review 2026-12-28)_
- _PLUGINS-26 (not built: #547) One record tells "the player chose none" from "the file was lost":
  when the daemon first reads the choice it writes it into `installed.json` as `chosen`: the ids the
  player wanted, empty for none, and `wanted`: the ones still to install. From then on
  `plugins-wanted.json` is not read again, so losing it changes nothing. With no file and no
  `chosen`, every plugin is wanted only when the PC is new: no `installed.json`, no `pairing.json`,
  no `tls\` folder and no plugin folder anywhere (the zip a tester unpacks and nobody else). On a PC
  that is not new and has no `chosen`, nothing is wanted, and Plugins says "No choice was found:
  add plugins from Known plugins". A file that can't be read (not JSON, an id that isn't a plugin
  id, more than the index's count) is reported at Settings → Plugins ("the plugin choice can't be
  read: <the reason>"), installs nothing, is left where it is, and is never read as "all". An
  unreadable `installed.json` is already refused whole and said (the installer's `damaged`). (the
  maintainer, 2026-12-25, #547; review 2026-12-28)_
- _PLUGINS-07 (not built: #547) While plugins are being added, Settings → Plugins and the cog's
  busy bar (`notices.md`) say "Adding <name>…" with a count, and a plugin that finishes appears in
  the list at once; a game that one of them serves is found (FIRSTRUN-01 to 09) as soon as that
  plugin loads. A plugin that failed is in Known plugins with Install (SETTINGS-89). A plugin left
  out is under "Not installed". (the maintainer, 2026-12-25, #547)_
- _PLUGINS-08 (not built: #547) The daemon makes no request for a plugin the player did not
  choose, and none while no plugin is wanted: a PC where every box was unticked makes no plugin
  request until the player presses Install on a Known plugin (a list check, PLUGINS-21, is a
  different request and is made when asked for). An update of GameSlate keeps the choice and never
  puts back a plugin the player left out or removed. (the maintainer, 2026-12-25, #547)_
- _PLUGINS-10 (not built: #547) Remove deletes an index install's files, record and permissions
  and returns it to Known plugins (SETTINGS-96), also for a plugin the installer put in. A removed
  plugin is not wanted again at the next start, and can be installed again at whatever version is
  then published (PLUGINS-17). The maps and pictures built for its games are kept unless the player
  says otherwise (SETTINGS-102). (the maintainer, 2026-12-25, #547)_

### A plugin that won't load, and no going back

- _PLUGINS-09 (not built: #547) There is no rollback: the kept previous version, `rollback`
  (`install-routes.ts:51`), `skipVersion` and the Roll back button go, for every plugin (decided
  2026-12-25). Instead a new version that doesn't pass its checks or won't load is dropped by
  itself and the working one stays (`activate`'s `undoSwapIn` already does this for a failed load,
  `installer.ts:402-`): the player sees at the plugin "<version> couldn't be installed: <the
  reason>, <the working version> is still in use", and that version's sha256 is recorded as
  `failedSha256` and not tried again by itself; a newer version is. Replaces SETTINGS-93's "keeps no
  version to roll back to" and changes the sentence in `plugin-architecture.md`, "Versions". (the
  maintainer, 2026-12-25, #547)_

### A bundled copy that is already installed (the maintainer's PC)

Only the maintainer's own PC holds one: presets in `<dataDir>/plugins`. Nobody outside has a copy,
and a tester's build is not migrated: its player unpacks the new zip (design answer Q7), which wants
every plugin (PLUGINS-26).

- _PLUGINS-11 (not built: #547) A preset folder whose id and version equal an index pin is
  replaced by the index's copy, in this order: the zip is fetched and installed under the installed
  folder (the later folder, so it wins, `daemon-paths.ts:41-48`), it loads, and only then the
  preset's folder is hidden (`hidden` in `installed.json`); a PC is never without the plugin, and a
  failed fetch leaves the preset as it was. Replaces SETTINGS-100's "hidden presets become
  uninstalled". (the maintainer, 2026-12-15, #36; design for #547)_
- _PLUGINS-12 (not built: #547) A preset folder whose id and version equal no pin (an unreleased
  build from `GAMESLATE_LOCAL_PLUGINS`, a newer one) is never replaced, hidden or deleted, and its id
  is not offered from Known plugins (SETTINGS-89). (the maintainer, 2026-12-15, #36; design for #547)_
- _PLUGINS-13 (not built: #547) The replacement loses nothing of the player's: the plugin's own
  folder holds code only. Built maps and pictures (`localAssetsDir`), the files the player let it
  read (`FILES-22`, by id), the spoiler level, pins and notes are keyed by the plugin's id and game,
  which do not change, and are not touched. A test installs over a preset that has a built map
  and a file grant and finds both. (the maintainer, 2026-12-15, #36; design for #547)_

### The signed plugin list: any one plugin updates alone

"One system for updates": a plugin of ours updates like one added by link, alone, between GameSlate
releases, from a list the maintainer signs. The core's own index (PLUGINS-02) stays the floor: with
no list, or a list that fails a check, nothing changes and every install works as before.

- _PLUGINS-14 (not built: #547) The list is `plugin-list.json` with `plugin-list.json.sig`, on a
  GitHub release named `plugin-list` of the core's repository, replaced at each signing. It is
  signed by the **existing release key**, under its own label `gameslate-plugin-list-v1` (a new
  line in UPDATES-02's list, so a list's signature never verifies as a statement's or a manifest's,
  nor the other way round). The statement that names the release key (`release-key.json` and its
  `.sig`) is put on the same release by the same job, and is checked against the built-in root key
  (UPDATES-13): a statement that is expired, of a lower serial than the one seen, or that names no
  key refuses the list. (the maintainer, 2026-12-25, #547)_
- _PLUGINS-15 (not built: #547) The list holds: `product` (`gameslate-plugin-list`), `sequence` (a
  whole number, higher at each signing), `issuedAt`, `expires`, `minCore` (the lowest GameSlate
  version that may use it) and `plugins`: for each **id the core's index already holds** the same
  entry the index has: `id`, `repo`, `version`, `url` (SETTINGS-87's shape), `sha256`, `size` and the
  plugin's `manifest` copy, validated by the index's own schema. It is at most 1 MiB (the index is
  about 110 KB for ten plugins). An id the core doesn't know, a URL of another shape, a manifest
  that needs a newer sdk than this core ships (`minSdk`, SETTINGS-65, said as "needs a newer
  GameSlate" and pointing at that update) or a list over its size refuses the entry or the list as
  said in PLUGINS-22. A new plugin is added by a core release, not by a list (Q11). (the maintainer,
  2026-12-25, #547)_
- _PLUGINS-16 (not built: #547) Order of checks, none used before the one before it passes: the
  statement against the root key; the list's signature against the release key; the product;
  `expires` by this PC's clock (a list past it is refused); `minCore`; `sequence` above the highest
  stored; each entry's shape. An entry is used only when its version is **higher than the core's
  index pin and higher than the installed version** (the list can never lower a pin, so an older
  list can't take a plugin back), and the zip still has to match its sha256, its manifest and its
  permissions as for any index install (SETTINGS-92). (the maintainer, 2026-12-25, #547)_
- _PLUGINS-17 (not built: #547) `plugin-list-state.json` in the install folder holds the highest
  `sequence` seen, that list's sha256 and the statement's serial, written to a new file and renamed
  (as UPDATES-20), before any entry of the list is used. A list of a lower `sequence`, or of the same
  `sequence` with other bytes, is refused after a restart too: that is what stops an old list
  being put back. A state file that can't be read refuses the list and says so, and is never reset by
  itself (`fail-loud.md`). A fresh PC has none: the first list seen sets it. A removed plugin
  installed again gets the version then published: the list's if it has a verified higher one, else
  the core's pin. (the maintainer, 2026-12-25, #547)_
- _PLUGINS-18 (not built: #547) Who may start the job: a `plugin-list` workflow, run by hand
  (`workflow_dispatch`) on `main` only, in the `release` environment, so the maintainer's approval is
  asked for every run exactly as for a release (`docs/signing.md`), with the same key secret and no
  other. It builds the list from `plugins.lock.json` and the manifest copies as they stand on `main`
  (the pin commits the maintainer already reviews, `testing.md`), takes `sequence` from the last
  list plus one, and fails when the statement expires within 30 days (UPDATES-04's rule) or the
  lock holds a plugin the index doesn't. Nobody else's push, tag or comment starts it. (design,
  #547)_
- _PLUGINS-19 (not built: #547) What one plugin update costs the maintainer: `yarn release-plugins`
  as today (release the plugin, pin it), merge the pin PR, start the `plugin-list` workflow and
  approve it once. No GameSlate release, no tag, no new zip of the core. The list is re-signed with
  no pin change as often as needed, before `expires`; its `expires` is 60 days after `issuedAt`, so
  one that was forgotten stops being used by itself. (design, #547)_
- _PLUGINS-20 (not built: #547) What a player sees, from a closed list of outcomes in the core's
  words (never text from the download, UPDATES-19): **missing or unreachable**: "couldn't fetch the
  plugin list (<the network's words>)", and nothing changes; **old** (its `sequence` isn't higher):
  nothing to report on a plain check, and "no newer plugin list" on Check now; **altered** (a
  signature, statement, product or shape that fails): "the plugin list didn't verify; nothing was
  changed"; **expired**: "the plugin list has expired; plugins stay as they are and update with
  GameSlate"; **needs a newer GameSlate** (`minCore`): "the plugin list is for a newer GameSlate".
  In every case the installed plugins keep working, the core's own index still offers its pins
  (SETTINGS-95), and no request but the four of the list was made. (design, #547)_
- _PLUGINS-21 (not built: #547) When the list is asked for, and no new timer: when Settings → Plugins
  opens (throttled to one a minute, as `POST /api/plugins/check` is, `install-routes.ts:80`), on
  **Check now**, and with GameSlate's own check: in the tester's build the update check of UPDATES-09
  (a minute after start, then every 24 hours), elsewhere the plugin check that already runs
  (`update-timers.ts`). UPDATES-17's "plugins added by URL are never re-read on a timer" stays true:
  nothing is added to the tester's build's timers. (the maintainer, 2026-12-25, #547)_
- _PLUGINS-22 (not built: #547) What an update of one plugin does: a newer verified version with
  **no new permission** is installed by itself at that check when its game is not running, and
  otherwise waits and is installed at the next check after the game stops (the waiting-for-game
  rule the installer has, `installer.ts:312-313`); one that adds a permission (SETTINGS-95's
  difference, memory and downloads both) **always waits for the player's yes**, naming what is new,
  never installs itself and never while its game runs. It can be turned off per plugin like any
  plugin's update switch. A plugin that lost its game's file lines or whose `minSdk` this core can't
  read waits too, said as such. Settings shows the same card as SETTINGS-95. (the maintainer,
  2026-12-25, #547)_
- _PLUGINS-23 (not built: #547) The list changes nothing about a plugin added by URL: those keep
  today's rules, the published sha256 must match, and an id the list names is not touched while a
  URL install holds it (SETTINGS-94). (the maintainer, 2026-12-25, #547)_
- _PLUGINS-24 (not built: #547) Tests: a throwaway root and release key made in a temp folder
  (never the maintainer's); lists that are unsigned, altered, expired, of a lower or equal
  `sequence` (also after the daemon restarts), of the wrong product, over its size, with an unknown
  id, with a lower version than the core's pin, and with a new permission; each is refused or
  waits as above, and no zip is requested for them. (design, #547)_

## What the maintainer must provide

Never an agent's to read or make: the keys (`docs/signing.md`, `security-design.md`).

- Nothing new for the choice, the installers or the core's own index: every sha256 is already in
  the signed core.
- For the list (PLUGINS-14 to 24): **no new key**. The existing release key signs it in the
  `release` environment, after the same approval; the maintainer only has to (1) approve the
  `plugin-list` workflow's environment run each time, (2) keep the root-signed statement current
  (it must have 30 days left when the job runs), and (3) add the tag ruleset or branch rule that
  limits who may create the `plugin-list` release's assets, as `docs/signing.md` does for `v*`
  tags.
- The list's fields (PLUGINS-15): `product`, `sequence`, `issuedAt`, `expires`, `minCore`, and for
  each plugin `id`, `repo`, `version`, `url`, `sha256`, `size`, `manifest`.

## Where the repo assumes the plugins are bundled

What changes, with the first place to look (each is a place to grep again when building):

| Place | Why it assumes bundling | Change |
|---|---|---|
| `package.json:13` `build:daemon`; `scripts/fetch-presets.mjs` | `yarn build` unpacks each pin into `dist/plugins` | stays, for development and tests: `dist/plugins` is no longer a release input |
| `tools/package-windows-tester.mjs:32`; `tools/package-release.mjs:20` | the zip and tarball hold `app/plugins`, `plugins` | drop the entries (PLUGINS-01) |
| `tools/release-manifest.mjs:83, 168`; UPDATES-04, 05, 11 step 6, 14 | the manifest names the lock's plugins and the zip's plugin folders | drop the plugin lines; the lock stays a build input of the index |
| `packages/daemon/src/updates/updater.ts:414`; `tester-updater.ts:39` (`appPluginsDir`) | compares installed and incoming plugins' permissions | drop; the permission step moves to "Update to" (SETTINGS-95) |
| `packages/daemon/src/config/daemon-paths.ts:41-48` | the first folder is the bundle's | keep `<dataDir>/plugins` and `GAMESLATE_PLUGINS_DIR` as the developer's folders; drop `here/plugins` |
| `deploy/windows/GameSlate.iss`; `tools/package-windows-installer.mjs`; INSTALLER-01 to 05; `tests/windows-installer.test.ts` | the installer unpacks the zip's folder | the Plugins page, the wanted file, the welcome line |
| `deploy/windows/Setup-GameSlate.ps1`, `README-tester.md` | the zip's setup and notes say plugins come with it | say they are added at the first start |
| `tools/deploy-chimeraos.mjs:44`; `tools/deploy-plugins.mjs`; `tools/pc.mjs:31` | the gaming PC is fed `dist/plugins` | stays: the maintainer's PC is the developer's; PLUGINS-11/12 say what it does |
| `tools/ui-demo.mjs:58, 102`; `tools/demo-session.mjs:77`; `tools/demo-stamp.mjs:5, 25`; `tools/build-demo-preflight.mjs:15`; `tools/site-shots.mjs:44`; `tools/build-demo.mjs:22` | the UI demo, the site's demo and the pre-commit stamp read built `dist/plugins` | none while `dist/plugins` stays a development folder; `ui:demo` needs no installer |
| `packages/daemon/src/assets/built-plugin.ts:10-29` and its tests; `tools/freedoom-extractor-check.mjs:28`; `tools/ui-check-reading-stopped.mjs:51` | tests read `dist/plugins` | none (development folder) |
| `.github/workflows/pages.yml:122, 163`; `release.yml:29-30` | the site build and the release's rehearsal include the lock and `dist/plugins` | the release keeps the lock as an index input; the site's build is unchanged |
| `tests/package-windows-tester.test.ts`, `tests/update-signing.test.ts`, `tests/release-workflow.test.ts`, `tests/known-plugins.test.ts`, `tests/first-run-empty-home.test.ts` | pin zip contents, the manifest's plugin lines, an index equal to the lock, a first run with presets | change with PLUGINS-01, 06 |
| `docs/specs/updates.md`, `windows.md`, `windows-installer.md`, `linux-install.md`, `settings.md` (the top of "Known plugins", SETTINGS-89, 93, 99, 100), `docs/plugin-architecture.md` ("bundled"), `docs/signing.md`, `README.md`, `tools/site/sections.mjs` | say the plugins come with it | reworded when built; this file is the order |
| the Linux install (`docs/specs/linux-install.md`, its installer script and tarball line) | the tarball holds `plugins/` and `linux-manifest.json` vouches for them | the stub's `--plugins` choice (PLUGINS-27), all by default; the unit's first start installs them (PLUGINS-06) |

## Build order (small pull requests, each one green on its own)

1. **Won't load, keep the working one; no rollback** (PLUGINS-09): remove `rollback`, the kept
   version, `skipVersion` and the button; test that a version that fails its checks or won't load
   leaves the working one and says why. Nothing else depends on bundling; ships before anything is
   removed.
2. **The choice record and the first-start install** (PLUGINS-06, 07, 08, 25, 26): a reader of
   `plugins-wanted.json` with `chosen`/`wanted` in `installed.json`, a loop over `installKnown` with
   bounded retries on an injected clock, "Try again", the first-run page's line. Nothing writes the
   file yet, so nothing changes for players.
3. **Replacing a bundled copy** (PLUGINS-11 to 13), still with the bundle shipped: the install-first,
   hide-after order and its test (a preset with a built map and a grant). Run on the maintainer's PC
   before step 7.
4. **The installers' choice** (PLUGINS-03 to 05, 27): `GameSlate.iss`, `package-windows-installer.mjs`,
   INSTALLER-01 to 05 and their test; the Linux stub's `--plugins` and `GAMESLATE_PLUGINS`
   (`linux-install.md`, `tests/linux-install.test.ts`); the CI's installer job (INSTALLER-11) installs
   with all, with none, with a list and silently.
5. **The signed plugin list, signing side** (PLUGINS-14, 15, 18, 19): the `plugin-list` workflow, the
   label in `tools/signing-keys.mjs` and its tests with throwaway keys, `docs/signing.md`. The
   maintainer's approval gate is set up by them (no key read by an agent).
6. **The signed plugin list, daemon side** (PLUGINS-16, 17, 20 to 24): fetch, verify, state file,
   the card, the checks' triggers; its tests.
7. **Stop bundling** (PLUGINS-01): `package-windows-tester.mjs`, `package-release.mjs`,
   `release-manifest.mjs`, the updater's plugin steps, UPDATES-05/11/14, `daemon-paths.ts`, the tests
   that pin them. After 5 and 6, because after it a build holds no plugin and the list is the only
   way a plugin updates between releases. Before the first public release.
8. **Words**: README, the site, `README-tester.md`, `plugin-architecture.md`, `signing.md`,
   `settings.md` (SETTINGS-93, 95, 99, 100 replaced by PLUGINS-), with the retired-words test of
   `tests/only-paired-words.test.ts`'s kind if wanted.

## Answered, and open

Answered by the maintainer's decisions and the review of 2026-12-28 (applied above):

- **Q1** a signed list between core releases: yes, part of the first version (PLUGINS-14 to 24).
- **Q2** which key signs it: the release key, in the same job's approval (PLUGINS-14, 18).
- **Q3** Install's yes covers all permissions: yes for now, with the welcome line (PLUGINS-03).
- **Q4** retry: a few bounded retries while the daemon runs, and "Try again" (PLUGINS-25).
- **Q5** the Linux install asks which plugins: named list or none, default all, no question
  (PLUGINS-27).
- **Q6** `size` in the index entry: yes (PLUGINS-02).
- **Q7** migrate a tester's old build: no; nobody outside has a copy.
- **Q8** the unsigned installer (UPDATES-22): no change.
- **Q9** `plugins-wanted.json` on Linux: `<dataDir>/plugins-wanted.json`.
- **Q10** `dist/plugins` keeps its name for development: yes.

Open, each with the recommended answer:

- **Q11** May the list add a plugin the core's index doesn't hold? Recommended: no; a new plugin is
  a core release, so the core's reviewed index stays the set of ids (PLUGINS-15).
- **Q12** Does a plugin's update install itself by default when it adds no permission?
  Recommended: yes, per plugin switch on, as for a plugin added by link, because "one system for
  updates" says ours are treated alike (PLUGINS-22).
- **Q13** `expires` of 60 days (PLUGINS-19): is that the right length? Recommended: yes; a list
  forgotten for two months stops by itself and the core's index still works.
- **Q14** The "new PC" test of PLUGINS-26 (no `installed.json`, `pairing.json`, `tls\` or plugin
  folder) wants a second look on a PC whose config folder the player moved. Recommended: keep it as
  written; the failure is "nothing is wanted" and a line saying so, never "all".
