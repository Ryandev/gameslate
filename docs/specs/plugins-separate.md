# Our plugins leave the core (#547, with #36's SETTINGS-99 and SETTINGS-100)

Design only but for PLUGINS-09 (built, bold: step 1 of the build order): the other criteria are
italic (`docs/specs/README.md`). Ids are `PLUGINS-01` onward.

## Decided

**Decided (the maintainer, 2026-12-25, #547):**

- "**One system, one system for updates.** Any one plugin can be updated in isolation, Doom for
  example."
- "**Our plugins aren't bundled.** The installer has Mabel download them, separately from the
  core, and they are treated like any other plugin." (This returns to the decision of 2026-12-15
  in #36.)
- "**Recommended installs them all.** Advanced can turn each one off, down to a barebones install,
  on Windows and Linux."
- "**No going back a version.** This replaces the kept previous version and its rollback."
- "**A plugin can be removed and installed again**, at whatever version is then published."
- "**A 'Check now' button** for plugins too."
- Proposed in the ticket, and taken into this design by the review of 2026-12-28 (not yet the
  maintainer's own words): "our updates come from a list we
  sign, separate from the Mabel release", "new permissions always wait for a yes", "no update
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
(`install-state.ts:54`). A first install through it passes `how = 'added'` (`installer.ts:223`), and `activate` then accepts every file line the plugin lists (`recordYes`, `installer.ts:456`); PLUGINS-06 changes that for a first-start install. Remove and "Update to <version>" for an index install exist (SETTINGS-95,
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

The maintainer's own PC, the one holder of bundled copies, is cleared by hand once (PLUGINS-01); no
migration is built.

## What the code does today (checked on `origin/main`, 2026-12-28)

- The bundled plugins are fetched at build time into `dist/plugins/<id>/` by `yarn build`
  (`package.json:13`, `scripts/fetch-presets.mjs:20-52`), each release checked against
  `plugins.lock.json`'s sha256.
- They go into the Windows zip as `app/plugins` (`tools/package-windows-tester.mjs:32`) and the Linux
  tarball as `plugins` (`tools/package-release.mjs:20`), so the signed manifest vouches for them
  file by file (UPDATES-05: "the zip's plugin folders are exactly the lock's ids at the lock's
  versions").
- The daemon reads plugin folders in this order, later folders winning: `<bundle>/plugins`,
  `<dataDir>/plugins`, the install folder `<installed>/plugins`, then `MABEL_PLUGINS_DIR`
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
  (`MABEL_LOCAL_PLUGINS`, `tools/local-plugins.mjs`).
- The installer is `deploy/windows/Mabel.iss`: Install, or Advanced install (location and a
  desktop icon, INSTALLER-02, 03); its `[Files]` takes the whole zip folder (`Mabel.iss:58-62`).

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
| **A plugin's update check (PLUGINS-97, 98, 100; built):** a GET of each installed plugin's manifest and, for a newer version, its zip: no query, cookie, referrer or body, Node's default headers. A plugin of ours: `https://github.com/<repo>/releases/latest/download/manifest.json` and the zip of SETTINGS-87's shape, both made by the core from the index, every hop on GitHub's hosts. A plugin added by link: its own link. A minute after the start when the last check ended over a day ago, then every 24 hours, unless the saved "Check for plugin updates" is off | the core, from the index (ours); the player, who added the link (by link); the manifest's words are the author's and never make an address for an index plugin | github.com, redirects as above; or the host in the link, which learns this PC's address each time |
| **(Replaced by PLUGINS-106, #1434.) The plugin list request:** GETs of `https://github.com/mabelguide/mabelguide/releases/download/plugin-list/plugin-list.json`, its `.sig`, and the statement `release-key.json` and its `.sig` from the same release; no query, cookie, referrer or body. At most once a day automatically (the daemon's start, Settings → Plugins opening, in the tester's build Mabel's own check), never with no index plugin installed, once at the first start for a wanted install, and on Check now (PLUGINS-21) | the core: four fixed URLs; the player's asking and the switch decide when | github.com, redirects as above; the repository's owner sees how many times the files were downloaded, not by whom |
| The request's headers | the core: none are set (`install/public-host.ts:114` passes only the redirect mode and a timeout), so Node's own defaults go out | the same |
| The PC's IP address, the time, TLS client details, the DNS question for the host | the network and the PC | the same, and the resolver |
| That a Mabel was installed, or asked for a list (a download count rises) | the player's choice and asking | the repository's owner, as a number; for a plugin zip that is the plugin's author, who learns that a copy was fetched and when, not by whom |
| What the list says, as it reaches the PC: ids, versions, URLs, sha256, sizes, and each plugin's manifest copy (its name, its games' names, its permission keys and labels) | the maintainer, through the signing job; the **manifest copy's words are the plugin's** (hostile text) | the daemon, which checks them (PLUGINS-15), and then the player, as plain text of at most 120 characters (a credit's "for" text 160, the manifest schema's own limit, `CREDIT_FOR_MAX`: the longest real one is 151), never as markup |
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

- _PLUGINS-01 (partly built: #547, #1093) The Windows zip, the Windows installer and the Linux tarball hold
  no plugin folder, and the loader's first folder (`<bundle>/plugins`) is no longer read for
  presets. The signed manifest names no plugin files (UPDATES-05's plugin line goes), and
  UPDATES-14's "or when the build adds a plugin" and UPDATES-11 step 6 go with them: a plugin the
  build carries no longer exists. Replaces SETTINGS-99. The one PC that holds copies in
  `<dataDir>/plugins` (the maintainer's gaming PC, put there by `tools/deploy-chimeraos.mjs:44`) is
  cleared by hand once, as a step of the release that stops bundling: delete the folders, then
  install from Known plugins; nothing is built for it, and SETTINGS-100 is withdrawn. (the
  maintainer, 2026-12-25 and 2026-12-28, #547) Built: the zip, the installer and the tarball hold
  no plugin, the loader and the manifest too (PLUGINS-69 to 71, 93; commits `2ba99699c`, `dfd01a69f`,
  PRs #1087, #1090, #1093). Not built or not verified: the by-hand clearing of the gaming PC's
  `<dataDir>/plugins`, and `tools/deploy-chimeraos.mjs` still puts plugins there._
- _PLUGINS-02 (not built: #547) The core still carries the index (SETTINGS-86 to 88) as its floor,
  and a test fails when an index entry has no sha256, a URL of another shape (SETTINGS-87) or no
  `size`, so every plugin the installer offers can be checked before it is opened. (the
  maintainer, 2026-12-25, #547)_

### The installers

- **PLUGINS-03** Install (the default button, INSTALLER-02) adds every plugin the
  index holds, with no question, and the welcome page says so in one line: "Install also adds
  Mabel's game plugins; Advanced install lets you leave some out, and you can see what each may
  do in Settings → Plugins." **The click is not a yes to any plugin's files.** A plugin brought by
  the installer asks exactly what a bundled plugin asks today and no more: "Read this game?" (the
  first time a game of it runs) and the build question's file lines at the first build (FILES-09);
  none of them is answered by the installer (PLUGINS-06). That is also the answer to #547's "Asks
  first". (the maintainer, 2026-12-25 and 2026-12-28, #547) Built in #1087, #1090 and #1093: the
  welcome line and the first install's "all" are held by `tests/windows-installer-plugins.test.ts`
  (the installer's script is read as text there; the compiled installer is run by
  `tests/windows-installer.test.ts`), the Linux "all" by `tests/linux-install-verify.test.ts`, and
  the files still asked about by `first-start-choice.test.ts`'s PLUGINS-63.
- **PLUGINS-04** Advanced install gains a Plugins page after the desktop-icon page:
  one tickbox per plugin, all ticked, each with the plugin's name, its games and its permissions in
  the core's words (the same lines SETTINGS-90 shows), and "Select none" / "Select all". Leaving
  every box unticked is allowed: a barebones install. The page is made at build time from the
  index: the installer fetches nothing, so it works offline and holds no plugin code. (the
  maintainer, 2026-12-25, #547) Built in #1087 (PLUGINS-82, 84): held by
  `tests/windows-installer-plugins.test.ts` (the page, its boxes and buttons, the build-time include)
  and `installer-offer.test.ts`.
- **PLUGINS-05** The choice is one file, `plugins-wanted.json`, beside the install's
  top folder (outside `app\`, which an update replaces, UPDATES-16): `{"installId": "<random>",
  "ids": [...]}`, the ticked ids, an empty list for none. The installer writes it when it is a first
  install, or when the player used the Plugins page, or gave `/PLUGINS=<ids, comma separated>` or
  `/PLUGINS=none` to a silent install (PLUGINS-27 checks the ids); each writing makes a new
  `installId`, so a reinstall's new choice is read (PLUGINS-26). A plain Install or a silent install
  over an existing one with no choice given writes nothing and leaves the old choice. The zip a
  tester unpacks by hand carries its own `plugins-wanted.json` listing every id of the index it was
  built from, so that path says "all" in a file and not by a missing one (PLUGINS-85). A new
  `installId` brings back every plugin the player removed under the last one, which is right for a
  reinstall where they ticked boxes; the zip's own file, which names every id, never replaces a
  choice already recorded (the Windows installer's half, PLUGINS-80 to 83, and the reader's half,
  PLUGINS-81, are built). The uninstaller removes the file with the install's folder
  (INSTALLER-07). (the maintainer, 2026-12-25, #547) Built in #1087, #1090 and #1093: the file's
  writers are held by `tests/windows-installer-plugins.test.ts` (installer), `tests/package-windows-tester.test.ts`
  (zip), `tests/linux-install-verify.test.ts` (Linux), and `tests/artifacts-have-plugins.test.ts`.
- **PLUGINS-27** On Linux the one-line command takes the same choice, with the default
  still all and no question: `... | sh -s -- --plugins n64,idtech1` for a named list, `--plugins
  none` for a barebones install (or the environment variable `MABEL_PLUGINS`, `none` or a
  comma-separated list, read by the stub). It writes `<dataDir>/plugins-wanted.json` as PLUGINS-05
  does: on a first install, or when a list or `none` was given. **Running the line again with no
  option never writes "all" over an earlier choice.** Every id is checked against the index's ids
  (the same check on Windows' `/PLUGINS=`): an id the index does not hold stops the install before
  anything is written, with the ids it does hold in the message. The stub takes the ids from the tag's
  own copy of the index (`packages/daemon/src/install/known-plugins.json`) and checks their shape
  (PLUGINS-05's rule) before it downloads anything; a run with no option on a first install records
  every id of that index, and on an install already there records nothing. The same list given
  again is a new choice (a new `installId`), and Mabel is restarted so the daemon reads it
  (the file is read only at its start). The installer inside the tarball takes `--plugins` too (for
  a run by hand) and checks only the ids' shape. (the maintainer, 2026-12-25, #547)
- **PLUGINS-86** On Linux the file is written with the swap, not before it: it is made beside its
  place, moved in with the program, and a run that fails and puts the old install back puts the old
  choice back too (a first install's file is removed), and the restart mark with it, so the message
  "the old install is put back" is true of the choice as well. Held for a failed copy, a failed move
  and a restart that fails, each with a choice given. (the lead, #1090, 2026-12-29)
- **PLUGINS-87** A folder at `plugins-wanted.json`, or a link to one, stops the Linux install before
  anything is written, saying so and that nothing was changed (as for the command and the unit):
  with a choice to write or without one (a plain run says nothing of "your plugin choice is kept"),
  and before the data folder's own folders are made, so "nothing was changed" is true on a home
  with no install. (the lead, #1090, 2026-12-29; #1105)
- **PLUGINS-88** The Linux default "all" is marked `"byDefault": true` (PLUGINS-81, 83) and is written
  only on a first install, which is all of these: no version record, no `mabel.mjs`, no
  `plugins-wanted.json` and no `installed/installed.json` (a daemon that has run has recorded what it
  holds, so removed plugins are not wanted again). Each of the four alone stops it, and a list or
  `none` the player gave has no mark. (the lead, #1090, 2026-12-29)
- **PLUGINS-89** A list or `none` given on Linux says, in its own lines, that until the zip stops
  holding the plugins (PLUGINS-01) Mabel still loads every plugin that came with the release, and
  that nothing already installed is removed. (as PLUGINS-82; the lead, #1090, 2026-12-29)
- **PLUGINS-90** `MABEL_PLUGINS` set to nothing is refused in the same words as `--plugins=`: a
  choice that is empty is never read as "all". (the lead, #1090, 2026-12-29)

### First start and the player's choice

- _PLUGINS-06 (partly built: #547, #1093; the signed list is not built, PLUGINS-14 to 24) At its first start the daemon asks for the signed list once
  (PLUGINS-21, replaced by PLUGINS-97/98 in #1434), so a new player gets each plugin's published version and not the core's older pin
  (a list that fails any check is not used: the core's pin is), and then installs each wanted id the
  index holds and nothing loads, through `installKnown`: one GET of the pinned zip each, one at a
  time, the sha256 checked, the manifest's id, version and permissions checked (SETTINGS-91, 92).
  **A first-start install is its own kind of install** (`how = 'first-start'`, where `installKnown`
  today passes `'added'`, `installer.ts:223`, and `activate` then calls `recordYes` for every
  folder and pattern, `installer.ts:456`): it records no file line and gives no reading Allow, so
  "Read this game?" and the first build's question ask as they do for a bundled plugin today
  (FILES-09). The permissions shown on the installer's page are kept with each wanted id
  (`wanted`, PLUGINS-26), and a late install (a retry, a newer published version) that asks for more
  than was kept waits for the player's yes, naming what is new. An id is dropped from what is wanted
  when installed, and kept, with its reason shown at the plugin (SETTINGS-97), when it fails. A hash
  or manifest mismatch is not retried by itself; a network failure is (PLUGINS-25). (the
  maintainer, 2026-12-25, #547) Built (PLUGINS-61 to 67): the install from the core's own index at
  the daemon's start, one at a time, as `how = 'first-start'` (`installer.ts:279, 465`), with no file
  line recorded (`first-start-choice.test.ts`, PLUGINS-63), the permissions kept and a later ask for
  more waiting. Not built: the request for the signed list (no daemon code reads a plugin list).
  A first start therefore installs the core's pin._
- _PLUGINS-25 (partly built: #547, #1093, #1104) A PC often starts before its Wi-Fi is up, so a first start that
  finds no network is not final: while the daemon runs, a wanted plugin that failed on the network is
  tried again after 15 seconds, then 1, 5 and 15 minutes, then 1 hour, and no more (five retries; a
  later Mabel start begins again), each wait counted on the monotonic clock
  (`@mabelguide/sources`' `monotonicMs`), never the wall clock. A failed plugin shows "Try again",
  which tries it at once and starts its waits over. These retries finish an install the player
  chose; they are not a check for updates and add no timer to the tester's build (UPDATES-17). While
  any wanted plugin is not installed yet, the first-run page says "Mabel's game plugins are on
  their way" in the bar (the page's body is SHELL-57's), and the Plugins page says which are waiting
  and why. (the maintainer, 2026-12-25, #547) Built: the retries and "Try again" (`first-start.ts:17-22`,
  held by `first-start.test.ts`, PLUGINS-65, 66) and the front page's "Mabel's game plugins are on
  their way." (PLUGINS-95, `NoGameBanner.tsx:103`). Not built (no such text found in
  `packages/web/src`): the first-run page's words and the Plugins page saying which are waiting and why._
- _PLUGINS-26 (partly built: #547, #1093) One record tells "the player chose none" from "the file is gone".
  When the daemon reads `plugins-wanted.json` it writes into `installed.json`: `chosen` (the file's
  `installId` and its ids, empty for none) and `wanted` (each id still to install, with the
  permissions shown for it). The file is read again only when its `installId` is not the recorded
  one (a reinstall's new choice); losing it changes nothing after that. **A missing file always
  means nothing is wanted**, and Settings → Plugins says "No plugin choice was found: add plugins
  from Known plugins"; it never means "all" (the hand-unpacked zip carries a file that says all,
  PLUGINS-05). A file that can't be read (not JSON, an id that isn't a plugin id, more than the
  index's count) is reported at Settings → Plugins ("the plugin choice can't be read: <the
  reason>"), installs nothing, is left where it is, and is never read as "all". An unreadable
  `installed.json` is already refused whole and said (the installer's `damaged`). (the maintainer,
  2026-12-25, #547) Built (PLUGINS-61, 62): `chosen` and `wanted` in `installed.json`, the new-`installId`
  rule, a missing file wanting nothing, an unreadable one installing nothing and held as
  `choiceProblem` (`installer.ts:251`, `first-start-choice.test.ts`). Not built: Settings → Plugins
  saying "No plugin choice was found…" or "the plugin choice can't be read: <the reason>" (no web
  code reads `choiceProblem`)._
- _PLUGINS-07 (not built: #547) While plugins are being added, Settings → Plugins and the cog's
  busy bar (`notices.md`) say "Adding <name>…" with a count, and a plugin that finishes appears in
  the list at once; a game that one of them serves is found (FIRSTRUN-01 to 09) as soon as that
  plugin loads. A plugin that failed is in Known plugins with Install (SETTINGS-89). A plugin left
  out is under "Not installed". (the maintainer, 2026-12-25, #547)_
- **PLUGINS-08** The daemon makes no request for a plugin the player did not
  choose, and none while no plugin is wanted: a PC where every box was unticked makes no plugin
  request until the player presses Install on a Known plugin (a plugin's own update check, PLUGINS-100, is a
  different request and follows its own rule). An update of Mabel keeps the choice and never
  puts back a plugin the player left out or removed. (the maintainer, 2026-12-25, #547) Built in
  #1093: held by `first-start-choice.test.ts` (no file or a choice of none: no request; a removed
  plugin is not put back by a later start).
- _PLUGINS-10 (not built: #547) Remove deletes an index install's files, record and permissions
  and returns it to Known plugins (SETTINGS-96), also for a plugin the installer put in. A removed
  plugin is not wanted again at the next start, and can be installed again at whatever version is
  then published (PLUGINS-17). The maps and pictures built for its games are kept unless the player
  says otherwise (SETTINGS-102). (the maintainer, 2026-12-25, #547)_

### The first start, daemon side (step 2 of the build order)

The criteria above that name the first run's page, the Plugins page, the cog's busy bar and the
signed list (PLUGINS-06's list request, PLUGINS-07, the page lines of PLUGINS-25 and 26) stay italic
until their screens are built. What the daemon does alone is held here, in narrower criteria that cite
the ones they build on. The Windows installer (PLUGINS-80 to 84), the zip's own file (PLUGINS-85) and the Linux stub (PLUGINS-27, 86 to 90) write `plugins-wanted.json`. A
wanted plugin's `permissions` are read from the daemon's own index when the file is read, so
"it asks for more than you were shown" (PLUGINS-67) cannot catch a gap between the installer's
screen and the daemon until the shown list is put in the file.

- **PLUGINS-61** The daemon reads `plugins-wanted.json` (PLUGINS-05, 26) once at its start, checked
  with a schema: `installId` (a short plain string) and `ids` (plugin ids, no repeats, at most as
  many as the index holds). **A missing file means nothing is wanted**: nothing is installed, no
  request is made, and the daemon never reads it as "all". A file that can't be read (not JSON, a
  wrong shape, an id that isn't a plugin id, a repeat, more ids than the index holds) installs
  nothing, is left where it is, is never read as "all" (a file over 16 KB, or not a plain file, is
  one of these), and its reason is kept for Settings →
  Plugins (`choiceProblem`). An id of the right shape that the index does not hold is not installed
  and is left out of `wanted`. (PLUGINS-26; the maintainer, 2026-12-25, #547)
- **PLUGINS-62** Reading a file writes into `installed.json` `chosen` (the file's `installId` and
  ids, empty for none) and `wanted` (each id of the index still to install, with the permissions
  the index shows for it). The file is read again only when its `installId` is not the recorded one;
  after that losing the file changes nothing, and the record survives a restart. (PLUGINS-26)
- **PLUGINS-63** A first-start install (`how = 'first-start'`) records no file line and gives no
  reading Allow, so "Read this game?" and the first build's question ask as for any plugin the
  player has not yet answered (FILES-09); it forgets an earlier yes under the same id, as an added
  plugin does. It is saved as an index install with its update switch off (SETTINGS-93). (PLUGINS-06)
- **PLUGINS-64** At its start the daemon installs each wanted id, one at a time, through
  `installKnown`'s path: one GET of the pinned zip each, nothing else. An id leaves `wanted` when it
  is installed, or found already installed or loaded. One that fails stays in `wanted` with the
  reason in the core's words (a rejected version's fixed words, or the network's own; anything
  else, which may carry a plugin's text, is the fixed "it could not be installed" and the detail
  goes to the debug log only). **A failed
  download never fails the start**, and a failure never stops the next id. A wanted id that the
  index no longer holds is dropped from `wanted` when tried. A wanted plugin whose install ended
  the process (a mark found at the start, with no plugin record to keep it at) keeps the zip's
  sha256 and the fixed "it didn't load" words at its wanted entry: a start doesn't fetch it again
  while the pin's sha256 is that one; "Try again" or another pin does. (PLUGINS-06, 26, 39)
- **PLUGINS-65** A wanted plugin that failed on the network is tried again after 15 seconds, then 1,
  5 and 15 minutes, then 1 hour, and no more (five retries; the next start begins again), each
  wait counted on the monotonic clock. A hash or manifest mismatch, or a rejected version, is not
  retried by itself. These retries are not a check for updates. Once the daemon is stopping, no
  timer is set and no further plugin is tried. (PLUGINS-25)
- **PLUGINS-66** `POST /api/plugins/try-again { pluginId }` tries one wanted plugin at once and
  starts its waits over. It is taken only from the PC's own page (PAIRING-10): a socket that is
  not loopback, a Host that is not a loopback name, a proxy header or a foreign Origin is refused,
  and an id that is not wanted, or one being installed now, is refused with 409 and its reason; an
  error nobody planned for is 500 in fixed words. A "Try again" during an earlier plugin's try
  starts that plugin's waits over and it is not tried a second time at once. (PLUGINS-25)
- **PLUGINS-67** No request is made for a plugin the player did not choose, or while nothing is
  wanted; a plugin the player removes or installs by hand leaves `wanted` and is not put back by a
  later start, a new core or the same file read again. A wanted plugin whose pin now asks for more
  than the permissions kept with it (a newer core's pin) is not installed by itself: it waits for
  the player's yes, with the reason "it asks for more than you were shown". Removing a plugin
  that is wanted but was never installed drops it from `wanted`. A built-in plugin the player
  hid is never wanted or fetched, and hiding one drops it from `wanted`: hidden wins over the file,
  and the player shows it again in Settings. The retry timer is not armed again for a plugin whose
  try has begun, even queued behind another's download. (PLUGINS-06, 08, 10)

### The Windows installer's choice (step 3, the Windows half)

PLUGINS-03 to 05 are built, as the zip holds no plugin since #1093 (PLUGINS-69). What the installer
and the daemon do with the file is held here.

- **PLUGINS-80** The daemon looks for `plugins-wanted.json` beside the install's top folder when the
  launcher names it (`MABEL_APP_DIR`: outside `app\`, which an update replaces), and in the data
  folder otherwise (Linux). (PLUGINS-05, 61)
- **PLUGINS-81** The file the hand-unpacked zip carries says so (`"fromZip": true`, nothing else
  than `true` is read), and **a zip's file never replaces a choice already recorded**: with a
  recorded choice it is not read; with none it is read as any file is (all, in a file). The
  same holds for the installer's own file when it is only the default "all" (`"byDefault": true`,
  PLUGINS-83); the installer's file of ticked boxes or `/PLUGINS=` has no mark, and a new
  `installId` of it replaces the recorded choice. (PLUGINS-05, 26; the lead, #1087, 2026-12-29)
- **PLUGINS-82** The installer's welcome page carries the line of PLUGINS-03, and Advanced install
  has a "Game plugins" page after the desktop-icon page (none when the offer is empty): a tickbox
  for each plugin of the offer, all ticked, with its games and its permission lines, and "Select
  none" and "Select all"; a plugin that reads files has the file lines Settings shows under "It may:"
  (FILES-06). It is not shown when `/PLUGINS=` is given. The page is made at build time and
  fetches nothing. (Written when the zip still held every plugin; since #1093 it holds none, and an
  install made before the file existed keeps its plugins, PLUGINS-72.) (PLUGINS-03, 04; the lead, #1087, 2026-12-29)
- **PLUGINS-83** The installer writes `plugins-wanted.json` beside the install's top folder, with a
  new `installId`, on a first install (every plugin of the offer, marked `"byDefault": true`: the
  first install after an uninstall that kept the data is one too, and must not bring back what the
  player removed, PLUGINS-81), on an Advanced install (the ticked ones), or with `/PLUGINS=<ids, comma separated>` or `/PLUGINS=none` (which wins over the
  page); a plain update or a silent install over an existing one with no choice writes nothing. An
  id the offer does not hold, one twice, or an empty list, stops the install before anything is
  written, with exit status 1, and names the ids it holds (a silent install shows no box and does
  not wait). The uninstaller removes the file, and the zip's own file is never copied
  over the installer's. (PLUGINS-05, 27)
- **PLUGINS-84** `mabel installer-offer` prints the index's plugins as JSON (id, name, games,
  permission lines as Windows says them, the same lines SETTINGS-90 shows). The installer's build
  runs it from the unpacked build, checks it (plugin ids, no id twice, no text that could break
  out of the script) and makes the page from it. (PLUGINS-04)
- **PLUGINS-85** The zip a tester unpacks by hand carries `plugins-wanted.json` beside `app/`, with
  `"fromZip": true`, an `installId` made from the ids (the same ids give the same file) and every id
  of the index it was built from (PLUGINS-05, 81). The installer never copies it (PLUGINS-83).
- **PLUGINS-91** A recorded choice is wanted again when its plugins are not here. A choice read by a
  build that held plugins left `wanted` empty because they were loaded; a build without them reads
  the same `installId` and fetched nothing. So at each start every id of the recorded choice that
  the index holds is wanted when it is not installed, not loaded, not hidden, not wanted already,
  and **not removed by the player**: removing a chosen plugin is recorded (`removed` in
  `installed.json`) and a new `installId` clears it (PLUGINS-05). An unreadable file does this for
  nothing. Decided (the lead, 2026-12-29, #1104): the fetch stays automatic although the permissions
  the player was shown are not recorded; a wanted entry keeps the pin's permissions as they were when it
  was wanted, and a later pin that asks for more still waits for a yes (PLUGINS-67). The installer page
  and the index come from one build, so what was shown and what is fetched differ only when a later
  Mabel finds a chosen plugin still missing, and "Read this game?" asks for each build before
  anything is read. The shown list is not put in `plugins-wanted.json`. (PLUGINS-26, 67; the lead, #1093, 2026-12-29)
- **PLUGINS-92** A plugin kept by a Linux update, a bare folder in `<dataDir>/plugins` with no
  install record (PLUGINS-72), is offered the core's newer pin like an index install: its card says
  "Update to <version>", Install over it works, and it can be removed. A copy as new as the pin gets
  no offer. The data folder is read-only to the daemon (the unit's sandbox), so Install writes the
  new copy under `installed/plugins`, which wins, and Remove deletes that copy and hides the kept
  one (PLUGINS-67): neither comes back after a restart. Held with the folders `daemonPaths` gives.
  (SETTINGS-95; the lead, #1093, 2026-12-29)
- **PLUGINS-93** Every artifact we package either holds plugins or has a writer of
  `plugins-wanted.json`: the zip's packer, the installer script, the Linux installer. A new
  `tools/package-*.mjs` fails a test until it is listed with its writer. (PLUGINS-01, 85)
- **PLUGINS-94** With no plugin installed (the PC's plugin list empty, nothing hidden) the front
  page's bar says "No game plugins are installed. Add them in Settings → Plugins.", and the words
  Settings → Plugins are a button (not underlined: underline is only for what opens the browser,
  SHELL-57) that opens Settings at Plugins; until the list has come it
  says nothing of plugins. (PLUGINS-25; the lead, #1093, 2026-12-29)
- **PLUGINS-95** The front page tells three states apart from the PC's own record (PLUGINS-26: the
  chosen plugins not installed yet) and its plugin list, in its bar:
  - nothing installed and nothing wanted: PLUGINS-94's words;
  - chosen plugins not installed yet and any of them has not failed: "Mabel's game plugins are
    on their way." (PLUGINS-25's words for the first-run page), with no prompt to add any;
  - the chosen ones all failed, or plugins were found and every one refused: "No game plugins could
    be installed. See Settings → Plugins.", the last two words opening Settings at Plugins.

  The PC tells the page one word, `chosen` (`coming`, `failed` or none), worked out on the PC (the
  refused half is the page's, from the list it already has): never an id or a plugin's or a failure's
  words (SETTINGS-257). On a phone the sentence's last words and its
  full stop stay together. (PLUGINS-25, 26, 94; the lead, #1104)

### Stop bundling, the build's side (step 6 of the build order)

PLUGINS-01 stays italic only for the gaming PC's by-hand clearing; the installer is built from the
zip's folder, so it holds no plugin either (PLUGINS-93); these hold the rest.
Built in step 6 of the build order: the zip, the tarball, the loader, the manifest and the updater.
Not built here: the installer's files, and the Settings page's "Allow and install" for an update
(the web's `needs-yes` and the `/api/updates/accept` route, now never produced), the sdk's
`plugins-mismatch` refusal reason and its `needs-yes` status: a follow-up for a core session.

- **PLUGINS-69** The Windows zip and the Linux tarball hold no plugin folder: `TESTER_FILES` and
  `RELEASE_FILES` name no `dist/plugins`, and a build that has no `dist/plugins` still packs.
  `yarn build` still unpacks the pinned plugins into `dist/plugins` for `yarn ui:demo` and
  `yarn deploy:chimeraos`, which name that folder themselves; a package never reads it. (PLUGINS-01;
  the maintainer, 2026-12-25 and 2026-12-28, #547)
- **PLUGINS-70** The loader's folders are `<dataDir>/plugins`, the player's installs and
  `MABEL_PLUGINS_DIR`: the folder beside the bundle (`<bundle>/plugins`) is not read, so a
  `plugins` folder next to `mabel.mjs` presents no preset. A developer who runs the bundle from
  `dist/` sets `MABEL_PLUGINS_DIR` to `dist/plugins` (`yarn ui:demo` does). (PLUGINS-01)
- **PLUGINS-71** `update-manifest.json` names no plugin: no `plugins` line, and the builder does not
  compare the zip's plugin folders with the lock (UPDATES-05); the checker that signs refuses a
  manifest carrying one; the updater reads none, so a staged build is never held for "a plugin asks
  for a permission" or "the build adds a plugin" (UPDATES-11 step 6 and UPDATES-14 go). (PLUGINS-01)
- **PLUGINS-72** An install made before the choice file existed keeps its plugins. A missing
  `plugins-wanted.json` with no recorded choice wants nothing and **fetches nothing, and removes,
  hides and unloads nothing**: a plugin already in `<dataDir>/plugins` or installed by the player
  stays loaded and listed as it was. The Linux installer replaces only the program's own files and
  `web/`, never `plugins/`, so an update from a tarball that held plugins keeps those folders in
  `<dataDir>/plugins`. (PLUGINS-26; the lead, 2026-12-29, on #1087 finding 5)

### A plugin that won't load, and no going back

- **PLUGINS-09** There is no rollback: the kept previous version, the `rollback` route, `skipVersion`
  and the Roll back button are gone, for every plugin (decided 2026-12-25). Instead a new version
  that doesn't pass its checks or won't load is dropped by itself and the working one stays: the
  player sees at the plugin "<version> couldn't be installed: <the reason>, <the working version> is
  still in use". The reason is one of three fixed phrasings of the core's own ("the download isn't a
  readable plugin", "it didn't pass Mabel's checks", "it didn't load"): what a check or the
  plugin said goes to the PC's log and never to the screen (`security-design.md`). **The working copy
  is kept until the new one has loaded**, in `working/<id>/`, with a mark in `installed.json` (the
  id, the working version, the new one) that a restart finds: a crash while loading ends with the
  mark still there, and the next start, before any plugin loads, puts the working copy back (a first
  install with nothing before it is removed). `failedSha256` is recorded **only when bytes that passed
  the hash fail inspection or loading**; a dropped connection or a full disk records nothing, so that
  version is tried again. Replaces SETTINGS-93's "keeps no version to roll back to" and changes the
  sentence in `plugin-architecture.md`, "Versions". Held by `installer.test.ts` (the order of the
  swap, the crash, the failures that record a zip and those that don't), `install-state.test.ts` (an
  older record reads), `PluginPage.test.tsx` and `PluginsPage.test.tsx` (the words at the plugin, and
  no way back). Going back to an older core version isn't supported: a core that finds the newer
  `installed.json` calls it damaged, and nobody outside has a copy to go back from. (the
  maintainer, 2026-12-25, #547; the lead, round 1 of #985)

  What follows is how that holds when a step fails half-way. `install-settle.test.ts` logs each
  rename, delete and record write as it happens and asserts the sequence.

- **PLUGINS-30** One function settles an install, `settleInstall(root)`: with a mark, if
  `working/<id>` exists it becomes `plugins/<id>`; when the mark says there was no working version,
  `plugins/<id>` is removed; only then is the mark cleared. Nothing else clears a mark or deletes
  `working/<id>`, but the success path after its record is saved. It is safe to run twice. Held by
  `install-settle.test.ts` ("settling twice").
- **PLUGINS-31** The order of an install, as it happens: the mark is written before the first folder
  moves; the record and the end of the mark are one write; the working copy is deleted only after
  that write, and a failed delete is logged and left for the next start (the install stays done,
  the player's yes is kept); on a failure, the mark is cleared only after the folders are back.
  Held by `install-settle.test.ts` ("the sequence"), each step proved by moving it.
- **PLUGINS-32** Every step that fails half-way ends with the working version on disk, recorded, and
  loading at the next start: the second rename of the swap, a `reload` that throws, the record
  write, and a plugin's `live.js` that throws while being checked. Held by `install-settle.test.ts`.
- **PLUGINS-33** An operation that finds a mark in memory (another plugin's install, a retry of the
  same one) settles it first; if it can't, it is refused, naming the plugin. Held by
  `install-settle.test.ts`.
- **PLUGINS-34** At the daemon's start the mark is settled before any plugin loads, guarded: a
  damaged record touches no folder and Mabel still starts; a folder in use is logged and
  Mabel starts without loading that plugin that time; a start that finds another Mabel on
  the port settles nothing. Held by `install-settle.test.ts`.
- **PLUGINS-35** Checking a zip's plugin can throw (its code is run): a throw is a `checks`
  rejection, with the fixed words, the cause in the log only, and the zip recorded, so it isn't
  fetched and run again every minute. Held by `install-settle.test.ts`, with a real `live.js`
  that throws.
- **PLUGINS-36** A rejected zip is charged to the id and version in its published manifest; with no
  published manifest, to no other plugin's record. Held by `install-settle.test.ts`.
- **PLUGINS-37** A failure that isn't a rejection (a hash that doesn't match, a lost connection) is
  tried again at the next hourly check, not every minute. Held by `install-settle.test.ts`.
- **PLUGINS-38** `failedSha256` is recorded only for faults of the bytes (unreadable, hash, manifest
  mismatch, failed checks); never for what is this PC's (another plugin provides the game, a core
  that can't take the contract, a missing game folder). Held by `install-settle.test.ts`.
- **PLUGINS-39** A version that stopped the process while loading is not installed again a minute
  after it is put back: the mark holds its zip's hash, and the start that settles it records that
  hash and the fixed words (`it didn't load`). Held by `install-settle-recovery.test.ts`. A disk
  that fills during an update leaves the mark too, and the next start then blames that zip: accepted
  (the player's Update still works, and a note in the mark that the load had begun would not tell a
  full disk from a crash), decided by the lead on #996.
- **PLUGINS-40** The mark is written before the plugin's code is run to check it, not after: a
  version whose check stops the process is settled by the next start like one that stopped it while
  loading, its zip recorded and not installed again by itself. What this PC can't take
  (`pcProblem`) runs no plugin code and is still checked before the mark. Held by
  `install-settle-late.test.ts`, with a check that never returns.
- **PLUGINS-41** A mark an operation finds that came from an earlier run (the start couldn't settle
  it, a folder being in use) is settled with its zip recorded, as the start would have. A mark this
  run wrote itself is not settled that way: the installer records its own failures. Held by
  `install-settle-late.test.ts` and, for the retry, `install-settle-recovery.test.ts`.
- **PLUGINS-42** An update to a plugin whose recorded version has no folder is installed as a first
  install: the mark says there was no working version, so one that doesn't load is removed, not
  left in `plugins/` beside a record of a version that isn't there. Held by
  `install-settle-late.test.ts`.
- **PLUGINS-43** A rejected zip is written to an installed plugin's record only when the record came
  from the same URL as the zip, whether or not a manifest was published for it. Held by
  `install-settle-late.test.ts`.
- **PLUGINS-44** A plugin from the core's own list counts as the same source for every version of
  it, though each version has a URL of its own: a rejected update is written at its record (the zip's
  hash and the fixed words, saying the working version is in use), as it is for one added by link.
  Held by `install-settle-folder.test.ts`.
- **PLUGINS-45** A folder in `plugins/<id>` with no record is never deleted by a refused update: the
  mark names the version its own `manifest.json` says, so it is put back whether the check refused
  or stopped the process. A folder whose manifest can't be read is not replaced: the update is
  refused before anything changes. Held by `install-settle-folder.test.ts`.
- **PLUGINS-46** A version that stopped the process is recorded as failed whether or not there was
  a working version in the mark (a folder that was gone, PLUGINS-42), so it isn't installed again
  after every restart. Held by `install-settle-folder.test.ts`.

### The signed plugin list: any one plugin updates alone

"One system for updates": a plugin of ours updates like one added by link, alone, between Mabel
releases, from a list the maintainer signs. The core's own index (PLUGINS-02) stays the floor: with
no list, or a list that fails a check, nothing changes and every install works as before.

- _PLUGINS-14 (replaced: #1434, by PLUGINS-97 to PLUGINS-108; the signed list's code goes last, PLUGINS-107) The signed list, its release and its label are dropped: an index plugin updates from its own link. (the maintainer, 2027-01-01, #1434)_
- _PLUGINS-15 (replaced: #1434, by PLUGINS-97) The list's entries are not used: an index plugin's manifest link is made by the core from the index. (#1434)_
- **PLUGINS-16** (removed with the list's code, PLUGINS-107; #1434) Order of checks, none used before the one before it passes: the
  statement against the root key and the shared record (PLUGINS-14); the list's signature against
  the release key; the product; `expires` by this PC's clock (a list past it is refused);
  (statement serial, `sequence`) against the stored pair: **lower is refused; the same pair with the
  same bytes is the current list, accepted again** (so an update waiting for its game still installs
  at the next check); the same pair with other bytes is refused; a higher pair is accepted; **the
  statement's serial never goes down, whatever the key, and the count of `sequence` goes on under
  one release key: a statement re-issued for the same key lets no older list back, a statement that
  names another key starts a new count at any `sequence`** (the lead's decision on PR 1271, 2026-12-31,
  replacing "a higher statement serial starts a new count"); each entry's shape. A list whose
  `expires` is more than 60 days after its `issuedAt`, or whose `issuedAt` is more than a day ahead
  of this PC's clock, is refused as another shape. **A kept list is offered only while the newest
  statement either road verified names the key that signed it** (its fingerprint, never the key, is
  kept beside the pair): after a statement that names another key or none, nothing of it is
  offered and its plugins don't count as pinned (PLUGINS-22) until a good list names them again;
  a renewal for the same key keeps it. An entry is used
  only when its version is **higher than the core's index pin and higher than the installed
  version** (the list can never lower a pin), and the zip still has to match its sha256, its
  manifest and its permissions as for any index install (SETTINGS-92). (the maintainer, 2026-12-25,
  #547) Built as the reading side (`plugin-list/`): the checks, the state and the entry rule; an
  installer's use of an entry, and PLUGINS-20's words, come later.
- **PLUGINS-17** (removed with the list's code, PLUGINS-107; #1434; the shared statement record's rules in it stay as PLUGINS-107 says) `plugin-list-state.json` in the install folder holds the highest
  (statement serial, `sequence`) seen, that list's sha256 and the time it was last checked, written
  to a new file and renamed (as UPDATES-20), before any entry of the list is used; the last verified
  list is kept beside it so that its entries stay known after a restart. A list below the pair is
  refused after a restart too: that is what stops an old list being put back. A state file that
  can't be read refuses the list and says so, and is never reset by itself (`fail-loud.md`). A
  fresh PC has none: the first list seen sets it. **The shared record of the newest statement is a
  file of its own** (`statement.json`, never inside the updater's `update/`), read when either road
  checks and only ever raised, so the updater's whole-state saves of `state.json` (which keeps its
  shape for older builds) can't put an older statement back; the record, the list's state and its
  files are all read before any request, and a damaged one, or a write the disk refuses, is an
  outcome in the core's words (`state-unreadable`, `state-unwritable`), never a throw. A list
  entry that needs a newer Mabel (`minSdk`, or another plugin contract) is read as such before the
  manifest's shape, so a key this core doesn't know doesn't make it "malformed". A list and its
  signature that straddle a publish are fetched once more before the list is refused. The last
  check's time and outcome (what makes an expired or old list asked for once a day, not at every
  start) are kept by whatever schedules checks (PLUGINS-21) in a file of its own, never in this
  state; `listCheckDue` reads a time ahead of the clock as due. The updater is given the same record
  (`UpdaterOptions.record`) by whatever wires both; left out, it keeps only `state.json`. A removed plugin installed again gets the version
  then published: the list's if it has a verified higher one, else the core's pin. (the maintainer,
  2026-12-25, #547)
- _PLUGINS-18 (replaced: #1434) Nobody signs a list, so there is no job to start and no sequence number. (#1434)_
- _PLUGINS-19 (replaced: #1434) A plugin release costs the maintainer no list and no signing run. (#1434)_
- _PLUGINS-20 (replaced: #1434, by PLUGINS-100) What a player sees of a check comes from a fixed list of sentences in the core's words. (#1434)_
- **PLUGINS-21** (replaced by PLUGINS-100 in #1434: only the switch, the once-a-day rule and Check now stay, for every plugin and not for a list; everything else below about the list, the hourly check of plugins added by link and UPDATES-17 does not hold once PLUGINS-100 and 102 are built) When the list is asked for, with no new timer and one switch on both
  systems. Automatically it is asked for **at most once a day**: at the daemon's start and when
  Settings → Plugins opens, each only when the last check is older than a day, and in the tester's
  build also with Mabel's own daily check (UPDATES-09). It is **not asked for at all while no
  plugin of the index is installed** (a barebones install makes no list request), except once at
  the first start for a wanted install (PLUGINS-06) and on **Check now**, which always asks once.
  One switch, "Check for plugin updates", on by default and read from the daemon's settings,
  turns the automatic asks off on Windows and Linux alike; Check now still asks. The hourly check
  of plugins added by link (`update-timers.ts`) is untouched and is not used for the list.
  UPDATES-17's "plugins added by URL are never re-read on a timer" stays true. **`PRINCIPLES.md` 4's
  list of what goes online gains this fetch in the same change that builds it**, linking this
  criterion. The updater is given the list's statement record in the change that first asks for the
  list. (the maintainer, 2026-12-25, #547) Built as the daemon half: the decision, the daemon's
  start and Settings → Plugins opening asking through one checker, and the switch read from the
  settings file; the switch's row, the Check now button and the tester build's daily ask are
  PLUGINS-96.
- _PLUGINS-96 (replaced: #1434, by PLUGINS-100) The switch, Check now and the last check's line are PLUGINS-100's. (#1434)_
- _PLUGINS-22 (replaced: #1434, by PLUGINS-101 and PLUGINS-102) What an update of one plugin does is one rule for every plugin. (#1434)_
- _PLUGINS-23 (replaced: #1434) There is no list to leave a plugin added by link alone: every plugin follows its own link (PLUGINS-97). (#1434)_
- _PLUGINS-24 (replaced: #1434, by PLUGINS-108) Tests of the list are replaced by the tests of PLUGINS-97 to 108. (#1434)_
## One link for every plugin (#1434)

**Asked for by the maintainer, 2027-01-01:** "I want a system a third party developer can use & I want users
to be able to scan the plugin qr code & thats enough for it to know how to install + update", and "what I
need is a way that plugins update independently of the core". This replaces the signed list (PLUGINS-14 to 24,
96). The security review is in #1434's comments; its answers are the criteria below. Not built: PRs go
in the order of #1434 (specs, then small PRs; the signed list's code last).

- **PLUGINS-97** Every plugin, ours or anyone's, installs and updates from its own manifest
  link. **For an index plugin the link is made by the core from the index**, at each check, never stored and never
  read from a manifest: `https://github.com/<repo>/releases/latest/download/manifest.json`, with the zip's address
  made from the index the same way (SETTINGS-87's shape in the same repository, never a relative name in the
  manifest, which would resolve under `latest/`). Every request and redirect stays on GitHub's hosts (SETTINGS-91);
  the manifest must name the index's id. An index install stays `kind: 'index'` (SETTINGS-93 keeps its record),
  and the `autoUpdate: false` saved with today's index installs was nobody's choice and is not read as one.
  A plugin added by link keeps its link as today. (Built: `install/update-check.ts`, `known-plugins.ts`;
  `install/index-update.test.ts`.)
- **PLUGINS-98** **The index is the floor.** A first install takes the version the index pins, by
  its hash; the next check brings a newer one. With no network, or a link that fails, what is installed
  keeps working, and a new Mabel still offers its pin (SETTINGS-95). Nothing installs a lower version (but
  PLUGINS-99). A newer version found by a check follows the rules of a plugin added by link: it installs
  by itself when none of its games runs and it asks for nothing new, and waits for the player's yes when
  it asks for more, after PLUGINS-101's day. The day's wait does not apply to the first
  check after an install the player made themselves (Add, Install or the Update button), who has just said
  yes: that check takes the newest at once (the lead session, 2027-01-01). A check that failed does not use
  it up. It is kept in `plugin-player-installs.json`, a file of its own, never a field of `installed.json`.
- **PLUGINS-99** **Taking a release back.** The index may list withdrawn versions, or zip hashes,
  of a plugin (`withdrawn: { versions, sha256 }` on an entry, read strictly, and never naming the entry's own
  pin; written by `tools/known-plugins-index.mjs` from the same field of `plugins.lock.json`, and absent while
  nothing is withdrawn). An installed one is not loaded and is replaced by the pin, even a lower one, and a check
  never offers it. This is the one exception to PLUGINS-98's "nothing lower", so a version number set too high
  cannot stop every later one from being newer. The loader refuses the copy with a fixed sentence
  (`isWithdrawn` of `plugins/loader.ts`, from the install record at the start and at each reload); the daemon's
  start and each check put the pin's zip in its place, by its hash, as an index install, on GitHub's hosts only.
  With no network the copy stays not loaded and says so in a fixed sentence, and the next start or check tries
  again, on every OS. A pin that asks for more than was accepted is not installed by this. A version is
  compared as numbers (`01.0.0` is `1.0.0`). A plugin added by another link under an id of the index is another
  author's: only a zip hash the index took back counts for it, never a version, and our pin is never put in its
  place. An update found before the index took it back is dropped when it is applied, whoever asks. The
  check's own zip of a kept copy (PLUGINS-92's data-folder copy) is not judged. (`install/withdrawn.test.ts`,
  `plugins/loader.test.ts`, `tests/known-plugins.test.ts`.)
- _PLUGINS-100 (not built: #1434; built so far, held by `install/update-timers.test.ts` and `install/index-update.test.ts`: the automatic check, once a minute after the start when the last one ended over a day ago and then every 24 hours, for every plugin, index or link, stopped by the saved `checkForPluginUpdates`, with the time of the last success and one of the core's kinds of failure kept in `plugin-update-state.json`. Not built: **Check now**, and Settings saying when the last check succeeded and the failure's sentence) **When it checks.** Once a day and on **Check now**, not every hour. One switch,
  "Check for plugin updates" (on by default, as PLUGINS-21 had it), stops the automatic checks for every plugin on
  Linux and Windows; each plugin keeps its own switch; Check now always asks once. Settings says when the last
  check succeeded, and a failed check shows one of a fixed list of sentences in the core's words, never a
  plugin's or a server's text. A newer zip is **downloaded at the check** and installed when no game of it runs
  (asked again right before the swap, on every path), and only while the switch is on: switched off, a
  waiting update is not installed by itself, even one that waited out its day (PLUGINS-110); it is not downloaded when the game stops, for an author's
  own host would learn when that was._
- **PLUGINS-110** **Off means off.** With the one Updates switch off (Settings → Updates, PLUGINS-100),
  a waiting update does not install by itself at any pass, the minute timer's or one after a check (Check
  now) or after a plugin's own switch is turned on, however long it has waited; the switch read is the
  live one, so turning it off while an update waits holds it. The switch is read before each plugin and
  again just before its swap, so turning it off while a zip downloads holds that plugin too. One exception: a
  version the index took back is still put back to this Mabel's pin with the switch off (PLUGINS-99). An explicit
  press ("Update now", "Allow and update") still installs. Turned on again, a waited-out update installs at the next pass. _(the lead,
  2027-01-01)_
- **PLUGINS-101** **An update waits a day before it installs by itself.** A check about a day
  later must still name the same zip sha256; another sha256 starts the wait again. One "first seen" time
  is kept in the pending record (with a mark that a check a day on named the same zip again: only a check
  sets it, so the minute's pass never installs on a stale record, but a game that ends after the day's
  check lets it install then). A first-seen time ahead of the clock starts the wait again. The Update button
  installs at once. An update that asks for anything new (a permission, memory, downloads: SETTINGS-95's
  difference) always waits for the player's yes and names it. (Built: `install/update-check.ts`,
  `installer.ts`; `install/update-wait.test.ts`. The card does not yet say "installs tomorrow".)
- **PLUGINS-102** (#1434; the card's drawing is PLUGINS-109) **Windows too.** UPDATES-17 is gone: the packaged build
  checks and installs updates as Linux does. The
  Windows PC games keep their hand-made list (WINGAME-01, 02): an index plugin with a game on it (today only
  `shipofharkinian`), where the OS reads PC games (`Os.games`, never a name), is asked nothing at its link, stays at
  the version this Mabel pins, says in its state (`updatesWithMabel`) "This plugin's updates come with Mabel.",
  and a newer pin installs by itself when it asks for nothing new (anything new waits for the player's yes). On Linux it
  updates like the rest. The
  unsupported-version notice reads the loaded manifest, not the index (`loader.ts`, PLUGINS-50). **PLUGINS-50 and WINGAME-02 read "the pinned one"** as
  this Mabel's pin, so a plugin updated from its link is no longer it. Proved by: `install/held-with-mabel.test.ts`
  (a fake Windows and a fake Linux through the real check) and `install/update-timers.test.ts`.
- **PLUGINS-111** **This Mabel's own pin is the update, with no wait** (#1434, the lead, 2027-01-01). When the
  list of the Mabel that runs pins a newer version of an index plugin than the one installed, the check makes that
  pin the waiting update, already waited out: it installs at the first check after the start with nothing
  pressed, as the pin of a plugin that stays with Mabel does (PLUGINS-102). The pin came with a signed Mabel, by
  its hash, so PLUGINS-101's day is not asked of it. Anything the pin asks for that is new (PLUGINS-101's
  difference) still waits for the player's yes, and the Updates switch turned off still stops it (PLUGINS-110). A
  version at the plugin's link newer than the pin is not installed at that check and is not downloaded; it waits
  its day (PLUGINS-101) counted from the next check on, once the pin is installed. A pin that is not newer changes
  nothing. The pin takes that place only when it can install by itself (nothing new asked, its zip not recorded
  as failed) or when the link names nothing newer than the pin: a pin that fails here, or waits for a yes, does not
  shut the link's newer version out; the card's own "Update to <pin>" still offers the pin. Built for Mabel 2.7.0.
  (`install/pin-at-once.test.ts`.)
- _PLUGINS-109 (not built: #1434) The card draws the sentence PLUGINS-102 puts in the plugin's state
  (`updatesWithMabel`), a picture first (`design-calls.md`)._
- _PLUGINS-103 (not built: #1434) **A newer plugin that needs a newer Mabel** (`minSdk`) waits, and Settings says so in
  the core's words._
- **PLUGINS-104** (the daemon's half is built, held by `install/address.test.ts` and
  `install/add-address.test.ts`; **not built: the web wording**, a picture goes to the maintainer first: Settings
  saying "<host> sees this PC's address each time Mabel checks" from the answer's `fetches.host`, and naming
  `fetches.replacesUrl` and `fetches.url` before Install) **The QR code holds the repository's address**,
  `https://github.com/<owner>/<repo>`.
  Only exactly that form is turned into a manifest link; a github.com link with a name, password, query or
  fragment, a port, or any link with a name or password in it, is refused at Add with a fixed sentence. A full
  link to a manifest elsewhere still works, typed or scanned. Add's answer carries, beside the preview,
  `fetches`: the link it will fetch, its host, and the old address when the plugin's id is installed from
  another one; a github.com link keeps its manifest and its zip on GitHub's hosts. The PC fetches a scanned or
  typed address only after the player presses Add: only the preview and install routes take an address, each a
  POST from Mabel's own page, and `public-host.ts` refuses private hosts. The address of one of ours (its
  manifest link, made from the index) is shown from the index with no request and installs the index plugin at
  its pin, never what the link serves; it is refused while the id is installed from another address, and any
  other link for an installed id names the old and the new address (`fetches.replacesUrl`, SETTINGS-94).
- **PLUGINS-105** `mabel-plugin qr <dir>` draws the code from the repository's address, for the README and
  for each release's page; ours get one too. A phone's own camera opens the plugin's page, whose README says
  how to add it. The code's content is exactly `https://github.com/<owner>/<repo>`, read from the `repository`
  field of the plugin's `package.json`; any other form (a `.git`, a slash, a query, another host, a `git+` prefix,
  none) is refused with one fixed sentence. It is an SVG (`docs/qr.svg`), made with no network and no
  dependency, and the same address always gives the same bytes. The template's README shows it, its check fails
  when the file is not the code the address gives (`qr --check`), and its release workflow ends each
  release's page with it. (Built for plugin repos in the sdk template; the core's known plugins get theirs
  from their own repos, not from the core.) The release step stops, naming both, unless package.json's `repository` is the repository the release is of, so
  a third party's page never shows a code for ours; `init` takes `--repository` and says when it used ours.
- _PLUGINS-106 (not built: #1434) What a check sends: a GET of each installed plugin's manifest and, for a newer
  one, its zip: no query, cookie, referrer or body, Node's default headers; to GitHub for ours, to the host
  in the link for a plugin added by link. `PRINCIPLES.md` 4 lists it in the change that builds it. What comes in
  (names, labels, notes of a manifest) is the author's and is shown as plain text._
- _PLUGINS-107 (not built: #1434) **Before the signed list's code (`plugin-list/`) is removed** (last): keep
  `updates/statement-record.ts` and `statement.json` and build the record directly in `cli.ts` with the same two
  folders (a test: a higher `statement.json` beside a lower `state.json` still refuses the older
  statement); keep the floor (UPDATES-35), the saved `checkForPluginUpdates` and the once-a-day rule of
  `check-due.ts`; drop `listed` from `releasePinned`; retire the label `mabel-plugin-list-v1` and never use it
  again; the `plugin-list` release and workflow steps go with it._
- _PLUGINS-108 (not built: #1434) Done when, tried on a real install of a released Mabel, old to new: a plugin made
  from the template by somebody else is scanned, installed and updated to a second version with nothing typed,
  on Linux and on the packaged Windows build; one of ours gets a new version with no new Mabel (no Mabel release is made only to carry newer plugins, but one
  Mabel release has to bring this updating, since the released 2.6.0 does not have it); each rule above
  has a test that fails without it._
- **PLUGINS-60** `mabel-plugin validate` refuses a plugin with a pack whose game says it has a
  map (its `panels.map` is not `false`) yet has neither `registry/games/<id>/manifest.json` nor
  asset code that builds that game's maps from the player's own files: the problem is labelled
  `map:` and names the missing file, so the author learns why the app would show no map. A pack with
  `panels: { map: false }`, one with a registry manifest, and one whose asset code serves its game,
  pass. _(#997 item 1)_
- **PLUGINS-68** `mabel-plugin validate` warns (a `warning:` line, exit 0) of a game whose
  source names program files for one system only: every name ends `.exe` (Windows only), or none
  does (Linux only). The warning names the game and the system it lacks, and says to name the
  program the other version ships under too, so that version is told "this version isn't
  supported yet" (SHELL-32) rather than nothing. A source with no program names (a game read in an
  emulator), and one naming both systems' files, get no warning. _(#1050 item 2, the maintainer,
  2026-12-29: Blasphemous named only its Linux file, so its Windows version under Proton was not
  recognised)_

- **PLUGINS-50** A plugin the release pins (its manifest equals the one in the release's own
  `known-plugins.json`, `releasePinned`, WINGAME-02) prints no "wasn't tested with core X" line when
  the daemon loads it: it shipped with this core, so the line says nothing anyone can act on, and
  the player's start printed up to nine of them (#988). A plugin that is not pinned (one the player
  added by URL, or a changed copy) keeps its line, once per load as before (SETTINGS-150: the
  author's log line is unchanged). Nothing else is quieted: a plugin's other warnings, and a
  refusal (a `minSdk` above the core's, a contract the core does not speak), are as loud for a
  pinned plugin as for any. (the lead's order, #988, 2026-12-29) Proved by: `loader.test.ts`, with
  nine pinned plugins listing only an older core, which log no line, a plugin that is not pinned,
  which logs its line, and a pinned plugin with a `minSdk` above the core's, which is refused with
  its reason in the log.

## What the maintainer must provide

Never an agent's to read or make: the keys (`docs/signing.md`, `security-design.md`).

- Nothing new for the choice, the installers or the core's own index: every sha256 is already in
  the signed core.
- For the list (PLUGINS-14 to 24): **no new key**. The existing release key signs it in the
  `release` environment, after the same approval. The maintainer reads the run's summary and
  approves each run (PLUGINS-19), and keeps the root-signed statement current (it must have 30
  days left when the job runs).
- **Two GitHub settings, for the maintainer's sitting:** (1) in the repo's `release` environment,
  "Deployment branches and tags": add the tag rule `plugin-list-*` beside `v*`; (2) in Settings →
  Rules → Rulesets, a tag ruleset on `plugin-list-*` that limits creating, updating and deleting
  those tags to the maintainer, as for `v*` (`docs/signing.md`, "Once", step 4). Until both are
  set, the `plugin-list` job can't run, by design.
- The list's fields (PLUGINS-15): `product`, `sequence`, `issuedAt`, `expires`, and for each plugin
  `id`, `repo`, `version`, `url`, `sha256`, `size`, `manifest`.

## Where the repo assumes the plugins are bundled

What changes, with the first place to look (each is a place to grep again when building):

| Place | Why it assumes bundling | Change |
|---|---|---|
| `package.json:13` `build:daemon`; `scripts/fetch-presets.mjs` | `yarn build` unpacks each pin into `dist/plugins` | stays, for development and tests: `dist/plugins` is no longer a release input |
| `tools/package-windows-tester.mjs:32`; `tools/package-release.mjs:20` | the zip and tarball hold `app/plugins`, `plugins` | drop the entries (PLUGINS-01) |
| `tools/release-manifest.mjs:83, 168`; UPDATES-04, 05, 11 step 6, 14 | the manifest names the lock's plugins and the zip's plugin folders | drop the plugin lines; the lock stays a build input of the index |
| `packages/daemon/src/updates/updater.ts:414`; `tester-updater.ts:39` (`appPluginsDir`) | compares installed and incoming plugins' permissions | drop; the permission step moves to "Update to" (SETTINGS-95) |
| `packages/daemon/src/config/daemon-paths.ts:41-48` | the first folder is the bundle's | keep `<dataDir>/plugins` and `MABEL_PLUGINS_DIR` as the developer's folders; drop `here/plugins` |
| `deploy/windows/Mabel.iss`; `tools/package-windows-installer.mjs`; INSTALLER-01 to 05; `tests/windows-installer.test.ts` | the installer unpacks the zip's folder | the Plugins page, the wanted file, the welcome line |
| `deploy/windows/Setup-Mabel.ps1`, `README-tester.md` | the zip's setup and notes say plugins come with it | say they are added at the first start |
| `tools/deploy-chimeraos.mjs:44`; `tools/deploy-plugins.mjs`; `tools/pc.mjs:31` | the gaming PC is fed `dist/plugins` | stays for development; the PC's own copies are cleared by hand once (PLUGINS-01) |
| `tools/ui-demo.mjs:58, 102`; `tools/demo-session.mjs:77`; `tools/demo-stamp.mjs:5, 25`; `tools/build-demo-preflight.mjs:15`; `tools/site-shots.mjs:44`; `tools/build-demo.mjs:22` | the UI demo, the site's demo and the pre-commit stamp read built `dist/plugins` | none while `dist/plugins` stays a development folder; `ui:demo` needs no installer |
| `packages/daemon/src/assets/built-plugin.ts:10-29` and its tests; `tools/freedoom-extractor-check.mjs:28`; `tools/ui-check-reading-stopped.mjs:51` | tests read `dist/plugins` | none (development folder) |
| `.github/workflows/pages.yml:122, 163`; `release.yml:29-30` | the site build and the release's rehearsal include the lock and `dist/plugins` | the release keeps the lock as an index input; the site's build is unchanged |
| `tests/package-windows-tester.test.ts`, `tests/update-signing.test.ts`, `tests/release-workflow.test.ts`, `tests/known-plugins.test.ts`, `tests/first-run-empty-home.test.ts` | pin zip contents, the manifest's plugin lines, an index equal to the lock, a first run with presets | change with PLUGINS-01, 06 |
| `docs/specs/updates.md`, `windows.md`, `windows-installer.md`, `linux-install.md`, `settings.md` (the top of "Known plugins", SETTINGS-89, 93, 99, 100), `docs/plugin-architecture.md` ("bundled"), `docs/signing.md`, `README.md`, `tools/site/faq.mjs` | say the plugins come with it | reworded when built; this file is the order |
| `docs/specs/windows-games.md` WINGAME-02 and its code and tests (the manifest compared with the index's entry) | "the plugin code this release pins" | the index's entry or a verified list's entry, by the whole manifest (PLUGINS-22) |
| `docs/signing.md`, `.github/workflows/release.yml`, `tests/release-workflow.test.ts`, `tests/workflow-pins.test.ts` | one kind of tag, `v*` | `plugin-list-*` tags too, the leak and expiry steps name the `plugin-list` release (PLUGINS-14, 18) |
| `PRINCIPLES.md` 4 | lists what goes online | gains the fetch of PLUGINS-97 to 106 when it is built (the list fetch of PLUGINS-21 is replaced) |
| the Linux install (`docs/specs/linux-install.md`, its installer script and tarball line) | the tarball holds `plugins/` and `linux-manifest.json` vouches for them | the stub's `--plugins` choice (PLUGINS-27), all by default; the unit's first start installs them (PLUGINS-06) |

## Build order (small pull requests, each one green on its own)

Building may start now on what none of the review's findings touch: `size` in the index (step 2's
test), the installers' choice pages, and the retries.

1. **Won't load, keep the working one; no rollback** (PLUGINS-09): remove `rollback`, the kept
   version, `skipVersion` and the button; keep the working copy until the new one has loaded, with
   the mark a restart finds; `failedSha256` only for bytes that fail inspection or loading. Nothing
   else depends on bundling; ships before anything is removed.
2. **The choice record and the first-start install** (PLUGINS-05 reading side, 06, 07, 08, 25, 26):
   a reader of `plugins-wanted.json` with `chosen`/`wanted` in `installed.json`, the
   `first-start` kind of install that records no file line, a loop over `installKnown` with bounded
   retries on an injected clock, "Try again", the first-run page's line. Nothing writes the file yet.
3. **The installers' choice** (PLUGINS-03 to 05, 27): `Mabel.iss`,
   `package-windows-installer.mjs`, INSTALLER-01 to 05 and their test; the Linux stub's `--plugins`
   and `MABEL_PLUGINS` (`linux-install.md`, `tests/linux-install.test.ts`); the hand-unpacked
   zip's file; the CI's installer job (INSTALLER-11) installs with all, with none, with a list and
   silently.
4. **The signed plugin list, signing side** (PLUGINS-14, 15, 18, 19): the `plugin-list-*` tag
   workflow with its summary job, the label in `tools/signing-keys.mjs` and its tests with
   throwaway keys, the prerelease test, `docs/signing.md` (the two settings, the leak and expiry
   steps). The maintainer's two settings come first (no key read by an agent).
5. **(Replaced by PLUGINS-97 to 108, #1434: one link for every plugin, the list's code removed last as PLUGINS-107 says.) The signed plugin list, daemon side** (PLUGINS-16, 17, 20 to 24, and the shared statement
   record): fetch, verify, state file, the card, the switch, the checks' triggers, WINGAME-02's
   widening; its tests.
6. **Stop bundling** (PLUGINS-01): `package-windows-tester.mjs`, `package-release.mjs`,
   `release-manifest.mjs`, the updater's plugin steps, UPDATES-05/11/14, `daemon-paths.ts`, the tests
   that pin them. After 4 and 5, because after it a build holds no plugin and the list is the only
   way a plugin updates between releases. Before the first public release. The maintainer's PC is
   cleared by hand in the same release.
7. **Words**: README, the site, `README-tester.md`, `plugin-architecture.md`, `docs/safety.md`,
   `PRINCIPLES.md` 4 (the fetch of PLUGINS-97 to 106), `settings.md` (SETTINGS-93, 95, 99,
   100 replaced by PLUGINS-), with the retired-words test of `tests/only-paired-words.test.ts`'s
   kind if wanted.

## Answered

By the maintainer's decisions (#547, 2026-12-25 and 2026-12-28) and the lead's review of
2026-12-28:

- **Q1** a signed list between core releases: yes, part of the first version (PLUGINS-14 to 24).
- **Q2** which key signs it: the release key, in the same approval (PLUGINS-14, 18).
- **Q3** Install's click covers the plugins' permissions: it covers nothing of their files; a plugin
  the installer brings asks exactly what a bundled one asks today, no more and no less
  (PLUGINS-03, 06). That is the answer to #547's "Asks first".
- **Q4** retry: a few bounded retries while the daemon runs, and "Try again" (PLUGINS-25).
- **Q5** the Linux install asks which plugins: a named list or none, default all, no question
  (PLUGINS-27).
- **Q6** `size` in the index entry: yes (PLUGINS-02).
- **Q7** migrate a tester's old build or the maintainer's PC: no migration; nobody outside has a
  copy, and the gaming PC is cleared by hand once (PLUGINS-01).
- **Q8** the unsigned installer (UPDATES-22): no change.
- **Q9** `plugins-wanted.json` on Linux: `<dataDir>/plugins-wanted.json`.
- **Q10** `dist/plugins` keeps its name for development: yes.
- **Q11** may the list add a plugin the index doesn't hold: no (PLUGINS-15).
- **Q12** an update with no new permission installs itself by default: yes, with a per-plugin
  switch (PLUGINS-22).
- **Q13** `expires` of 60 days: yes (PLUGINS-19).
- **Q14** the "new PC" test: gone; a missing file means nothing is wanted (PLUGINS-26).
