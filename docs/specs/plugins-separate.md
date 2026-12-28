# Our plugins leave the core (#547, with #36's SETTINGS-99 and SETTINGS-100)

Design only: nothing here is built, so every criterion is italic (`docs/specs/README.md`). Ids are
`PLUGINS-01` onward.

**Decided (the maintainer, overnight plan 2026-12-28):** "our plugins leave the core and come with
the installer as separate downloads (all by default; Advanced can leave any out; each updates and
is removed like any other)". It must be in before the first public release, so #547's "the next
release can still bundle them" no longer holds. This replaces SETTINGS-99 and SETTINGS-100 (not
built, `settings.md`) and changes SETTINGS-93 (see PLUGINS-09).

## The smallest version that does what was decided

Most of it exists. A known plugin is installed from the core's own index already: the index is
`packages/daemon/src/install/known-plugins.json`, made from `plugins.lock.json` (SETTINGS-86 to 88);
`PluginInstaller.installKnown` (`install/installer.ts:214`) fetches exactly the pinned zip, checks
its sha256 against the index (`fetch-plugin.ts:256-269`), installs it through the one install path
(`installer.ts` `activate`, 402-) and records it as `kind: 'index'` (`install-state.ts:54`). Remove
and "Update to <version>" for an index install exist (SETTINGS-95, 96). So the smallest version is:

1. The release stops carrying plugin folders (PLUGINS-01).
2. The installer asks which plugins (default all) and writes the answer to one small file
   (PLUGINS-03 to 05).
3. The daemon, at its first start, installs what that file names through `installKnown`
   (PLUGINS-06 to 08), with no new fetch code, no new key and no new signed file.
4. An index install gets a rollback like any other (PLUGINS-09), and a bundled copy left from before
   is replaced without a gap (PLUGINS-11 to 13).

A plugin's update therefore rides the core's release: the new core carries newer pins, and Settings
offers "Update to <version>" (SETTINGS-95). A plugin that can update on its own, between core
releases, needs a signed list outside the core: that is the open question Q1, with its fields named
in the section "What the maintainer must provide".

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
| The installer's choice: plugin ids, in `plugins-wanted.json` beside the install (never sent) | the player, on the installer's Plugins page, and the core's list of ids | the daemon on the same PC, read from disk; an id the index does not hold is ignored; nothing leaves |
| The installer's own requests | none: the installer fetches nothing and runs no plugin code (PLUGINS-04) | nobody |
| A plugin zip request: a GET of `https://github.com/<repo>/releases/download/v<version>/<id>-<version>.zip` with no query, cookie, referrer or body, once per plugin installed | the core: the URL is read from its own index, built from `plugins.lock.json`; the player's choice decides which | github.com over https; its redirects (5 at most, each https, github.com, `objects.githubusercontent.com` or `release-assets.githubusercontent.com` only) go on to a signed CDN address (`fetch-plugin.ts:246-252, 256`; SETTINGS-91) |
| The request's headers | the core: none are set (`install/public-host.ts:114` passes only the redirect mode and a timeout), so Node's own defaults go out | the same |
| The PC's IP address, the time, TLS client details, the DNS question for the host | the network and the PC | the same, and the resolver |
| That a GameSlate was installed (the release's download count rises, once per chosen plugin) | the player's choice | the repository's owner, as a number; the owner is the plugin's author, so the author learns that a copy was installed and when, not by whom |
| The reason a plugin was not installed ("couldn't fetch <zip> (<the network's words>)") | the core's words around the network's | the screens that may see Settings (a paired device or the PC), at the plugin (SETTINGS-97) |
| The permissions shown on the installer's page | the core's words for each key; a label a plugin wrote is plugin-controlled | the player, as plain text of at most 120 characters, never as markup |
| `installed.json`: `kind: 'index'`, the zip's URL and sha256, the accepted permissions | the daemon | itself; never sent anywhere |
| Nothing else: no game, path, build, image hash, save data, device name or PC name | - | - |

Assumptions applied: the sha256 the installer's choice leads to is the core's, from the index in the
signed build (UPDATES-11), so a changed release file, a swapped CDN file or a hostile redirect is
refused by the hash before the zip is opened; the zip's own manifest must be the id and version
the index names and its permissions exactly those shown (SETTINGS-92); a plugin that fails to load
is put back (`installer.ts` `undoSwapIn`); the plugin's author cannot add a URL, a field or an update
channel to an index install (no manifest URL is kept, SETTINGS-93).

## Criteria

### The release

- _PLUGINS-01 (not built: #547) The Windows zip, the Windows installer and the Linux tarball hold
  no plugin folder, and the loader's first folder (`<bundle>/plugins`) is no longer read for
  presets. The signed manifest names no plugin files (UPDATES-05's plugin line goes), and
  UPDATES-14's "or when the build adds a plugin" and UPDATES-11 step 6 go with them: a plugin the
  build carries no longer exists. Replaces SETTINGS-99. (the maintainer, 2026-12-28, #547)_
- _PLUGINS-02 (not built: #547) The core still carries the index (SETTINGS-86 to 88), and a test
  fails when an index entry has no sha256, a URL of another shape (SETTINGS-87) or no `size`, so
  every plugin the installer offers can be checked before it is opened. (the maintainer,
  2026-12-28, #547)_

### The installer

- _PLUGINS-03 (not built: #547) Install (the default button, INSTALLER-02) adds every plugin the
  index holds, with no question, and the welcome page says so in one line: "Install also adds
  GameSlate's game plugins (Advanced install lets you leave some out)". Choosing Install is the
  yes to those plugins' permissions, as unpacking the build was for a bundled plugin (UPDATES-14's
  "the build they unpacked"). (the maintainer, 2026-12-28, #547)_
- _PLUGINS-04 (not built: #547) Advanced install gains a Plugins page after the desktop-icon page:
  one tickbox per plugin, all ticked, each with the plugin's name, its games and its permissions in
  the core's words (the same lines SETTINGS-90 shows), and "Select none" / "Select all". Leaving
  every box unticked is allowed. The page is made at build time from the index: the installer
  fetches nothing, so it works offline and holds no plugin code. (the maintainer, 2026-12-28,
  #547)_
- _PLUGINS-05 (not built: #547) Finishing the install writes `plugins-wanted.json` beside the
  install's top folder (outside `app\`, which an update replaces, UPDATES-16): `{"ids": [...]}`, the
  ticked ids, empty for none. A silent install (`/SILENT`) writes all, as Install does. The
  uninstaller removes it with the install's folder (INSTALLER-07). (the maintainer, 2026-12-28, #547)_

### First start, update, rollback, remove

- _PLUGINS-06 (not built: #547) At its first start the daemon installs each id of
  `plugins-wanted.json` that the index holds and nothing loads, through `installKnown`: one GET of the
  pinned zip each, one at a time, the sha256 of the index checked, the manifest's id, version and
  permissions checked (SETTINGS-91, 92). No plugin is installed when the file is absent and the
  PC is not new; when it is absent on a new PC (no `installed.json`, nothing loaded from a preset
  folder), as with the zip a tester unpacks or the Linux install, every plugin is wanted, as
  PLUGINS-03. An id is dropped from the file when it is installed, and kept (with its reason shown,
  SETTINGS-97) when the fetch fails; it is retried at the next start, not in a loop. (the
  maintainer, 2026-12-28, #547)_
- _PLUGINS-07 (not built: #547) While plugins are being added, Settings → Plugins and the cog's
  busy bar (`notices.md`) say "Adding <name>…" with a count, and a plugin that finishes appears in
  the list at once; a game that one of them serves is found (FIRSTRUN-01 to 09) as soon as that
  plugin loads. A plugin that failed is in Known plugins with Install (SETTINGS-89). (the
  maintainer, 2026-12-28, #547)_
- _PLUGINS-08 (not built: #547) The daemon makes no request for a plugin the player did not
  choose, and none while no plugin is wanted: a PC where every box was unticked makes no request
  until the player presses Install on a Known plugin. (the maintainer, 2026-12-28, #547)_
- _PLUGINS-09 (not built: #547) An index install is updated and rolled back like any other: when the
  index pins a newer version, "Update to <version>" installs it after the player confirms the
  permissions it adds (SETTINGS-95), and the version replaced is kept, so Roll back returns to it,
  when the earlier copy came from the same repository (`https://github.com/<repo>/`), not only
  when its URL was equal. This changes SETTINGS-93's "keeps no version to roll back to". It still
  has no auto-update switch and no manifest URL: its updates are the core's pins. (the maintainer,
  2026-12-28, #547)_
- _PLUGINS-10 (not built: #547) Remove deletes an index install's files, record and permissions
  and returns it to Known plugins (SETTINGS-96), also for a plugin the installer put in. A
  removed plugin is not wanted again at the next start: the file's id was dropped (PLUGINS-06). The
  maps and pictures built for its games are kept unless the player says otherwise
  (SETTINGS-102). (the maintainer, 2026-12-28, #547)_

### A bundled copy that is already installed (the maintainer's PC)

Only the maintainer's own PC holds one: presets in `<dataDir>/plugins`. A player's tester build
would too, until the first release without plugins (PLUGINS-01) replaces `app/` whole; the tester
builds are not migrated and their players unpack the new zip, which wants every plugin (PLUGINS-06).

- _PLUGINS-11 (not built: #547) A preset folder whose id and version equal an index pin is
  replaced by the index's copy, in this order: the zip is fetched and installed under the installed
  folder (the later folder, so it wins, `daemon-paths.ts:41-48`), it loads, and only then the
  preset's folder is hidden (`hidden` in `installed.json`); a PC is never without the plugin, and a
  failed fetch leaves the preset as it was. Replaces SETTINGS-100's "hidden presets become
  uninstalled". (the maintainer, 2026-12-28, #547)_
- _PLUGINS-12 (not built: #547) A preset folder whose id and version equal no pin (an unreleased
  build from `GAMESLATE_LOCAL_PLUGINS`, a newer one) is never replaced, hidden or deleted, and its id
  is not offered from Known plugins (SETTINGS-89). (the maintainer, 2026-12-28, #547)_
- _PLUGINS-13 (not built: #547) The replacement loses nothing of the player's: the plugin's own
  folder holds code only. Built maps and pictures (`localAssetsDir`), the files the player let it
  read (`FILES-22`, by id), the spoiler level, pins and notes are keyed by the plugin's id and game,
  which do not change, and are not touched. A test installs over a preset that has a built map
  and a file grant and finds both. (the maintainer, 2026-12-28, #547)_

## What the maintainer must provide

For the smallest version: nothing new. The sha256 that vouches for a plugin download is already in
the index inside the signed core; no key is made or used, and no plugin file is signed on its own.

If plugins are to update between core releases (Q1), a signed list is needed, signed by the existing
release key (never an agent's to read or make: `docs/signing.md`):

- `plugins-index.json` and `plugins-index.json.sig` on each GitHub release, a new kind in UPDATES-02's
  list of signature labels (say `gameslate-plugin-list-v1`), made by the release job after the maintainer's
  approval, with the same key, statement and expiry rules as the update manifest (UPDATES-13);
- fields: `product`, `sequence` (a number that only rises, so an old list is refused), `issuedAt`,
  `expires`, `minCore` (the lowest core that may use it), and `plugins`: each `id`, `version`, `url`
  (the SETTINGS-87 shape), `sha256`, `size`, and the manifest's `minSdk` and permission keys; and
  the maintainer's own answer to Q2 (which release key signs it).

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
| the Linux install (`docs/specs/linux-install.md`, its installer script and tarball line) | the tarball holds `plugins/` and `linux-manifest.json` vouches for them | the unit's first start installs all, as PLUGINS-06; Remove in Settings stays |

## Build order (small pull requests, each one green on its own)

1. **Rollback for an index install** (PLUGINS-09): `installer.ts` `previous`, `info`, SETTINGS-93's
   text, the tests. Nothing else depends on bundling; ships before anything is removed.
2. **The wanted file and the first-start install** (PLUGINS-06 to 08): a reader of
   `plugins-wanted.json` and a loop over `installKnown`, with a fake fetch in its tests; the screen's
   "Adding…" line. Nothing writes the file yet, so nothing changes for players.
3. **Replacing a bundled copy** (PLUGINS-11 to 13), still with the bundle shipped: the install-first,
   hide-after order and its test (a preset with a built map and a grant). Run on the maintainer's PC
   before step 5.
4. **The installer's Plugins page and welcome line** (PLUGINS-03 to 05): `GameSlate.iss`,
   `package-windows-installer.mjs`, INSTALLER-01 to 05 and their test; the CI's installer job
   (INSTALLER-11) installs with all, with none and silently, on a Windows runner.
5. **Stop bundling** (PLUGINS-01): `package-windows-tester.mjs`, `package-release.mjs`,
   `release-manifest.mjs`, the updater's plugin steps, UPDATES-05/11/14, `daemon-paths.ts`, the
   tests that pin them. Last, because after it a build holds no plugin. Before the first public
   release.
6. **Words**: README, the site, `README-tester.md`, `plugin-architecture.md`, `signing.md`,
   `settings.md` (SETTINGS-99, 100 replaced by PLUGINS-01, 11), with the retired-words test of
   `tests/only-paired-words.test.ts`'s kind if wanted.
7. **Optional, Q1:** the signed plugin list.

## Open questions (each with the recommended answer)

- **Q1** Should a plugin update between core releases? Recommended: no for the first public release
  (its update rides the core's release, pinned and signed already); build the signed list only if
  a plugin must ship a fix faster than a core release.
- **Q2** If Q1 is yes, which key signs the plugin list? Recommended: the release key, in the same job
  after the same approval, so no second secret exists.
- **Q3** Is Install's yes (PLUGINS-03) enough consent for all plugins' permissions with no list
  shown? Recommended: yes, as unpacking the build was; the welcome line says it and Advanced shows
  the permissions.
- **Q4** Does a PC that is offline at first start get its plugins later by itself? Recommended: only
  at the next start (PLUGINS-06), and the Known plugins list always offers Install; no background
  retry loop.
- **Q5** Does the Linux install ask which plugins? Recommended: no, all by default, with
  Remove in Settings → Plugins to drop one; the installer script has no page.
- **Q6** Should `size` join the index entry (PLUGINS-02)? Recommended: yes, so a download over
  its size is refused before the cap (`BUNDLE_MAX_BYTES`, 64 MiB).
- **Q7** Should a tester's old zip build be migrated (they have `app/plugins`)? Recommended: no;
  testers unpack the new zip once (PLUGINS-11's note) before the first public release.
- **Q8** Does the unsigned installer (UPDATES-22, not built) matter more once it holds the choice
  page? Recommended: no change: the page holds no code to run and fetches nothing.
- **Q9** Where does `plugins-wanted.json` live on Linux? Recommended: `<dataDir>/plugins-wanted.json`,
  the same name; Windows' `{app}` is the install's top folder.
- **Q10** Does `dist/plugins` keep its name for development? Recommended: yes; renaming churns a
  dozen tools for no player's gain.
