# Specs: acceptance criteria

What the app must do, in the maintainer's words, each with an id that its tests name. Why: until
2026-12-09 the maintainer's requests lived only in the chat; fixes were checked by screenshot and
nothing tied a test to the promise it kept, so a later change could undo one unseen.

## The rules

- **A report or a request becomes criteria first,** then a test that fails, then the change.
- **A recorded decision wins over a remembered request.** Before writing a criterion from a chat,
  search `docs/` for a decision on it (`grep -rn "Decided" docs/`) and cite it. Why: on 2026-12-09
  a criterion lifted from the chat said the `.local` toast shows from the bottom; the maintainer
  had decided the next minute it stays at the top (`docs/ui-polish-notes.md`).
- **One criterion, one checkable promise.** Say what the player sees or can do, not how the code
  does it. Where it came from goes after it (who, when).
- **Every criterion is named by at least one test or offline check**: `it('ITEMS-03: …')` in a
  vitest file, or `/* ITEMS-03 */` beside an `expect(...)` in a `tools/ui-check*.mjs` check.
  `tests/spec-trace.test.ts` fails on a criterion no test names, and on a test naming one that
  doesn't exist. Write each id in full: "SETTINGS-846, 847" names only the first.
- **Taste is held by approved screenshots** (`tools/ui-baselines.mjs`): a criterion only a picture
  can hold ("the gold reads as a page") is named there, with the screen that shows it.
- **A criterion changes only when the maintainer changes it.** Replace its text and say when; retire
  an id by deleting it with its tests, never by reusing it.
- **Take a new id from `yarn spec:next-id ITEMS`** (its own prefix), after `git fetch`: it skips those open pull requests
  took. Run `yarn spec:next-id --check` just before pushing too: another branch can take the id while you
  build (two clashes on 2026-12-30). A new prefix also goes into `SPEC_PREFIXES`
  (`packages/sdk/src/game-support/support-text.ts`), or SUPPORT-27 fails.
- **A promise not built yet** is recorded in italics, not bold, with "(not built: why)" after
  its id: `- _SETTINGS-44 (not built: …) …_`. The trace reads only bold ids, so it asks no test
  of it; building it makes it bold, with its test, in the same change. Why: on 2026-12-12 "a
  folder the player chose" sat in a built criterion, held by a test that made up the folder.
- **Game-specific criteria** (one pack's floor names, songs, bottles) live in that plugin repo's
  `docs/specs/`, held by its own tests in the same way.

## Areas

| File | Ids |
|---|---|
| [shell.md](shell.md) | `SHELL-`: the page, the bar, what every screen shows |
| [map.md](map.md) | `MAP-`: the map page |
| [coop.md](coop.md) | `COOP-`: co-op partners on the map |
| [items.md](items.md) | `ITEMS-`: the items page and its checklists |
| [missions.md](missions.md) | `MISSIONS-`: missions and the walkthrough |
| [achievements.md](achievements.md) | `ACHIEVE-`: a game's achievements list in the pack, its Missions tab, the warning above Next, and nothing leaving the PC (#1172; spec only, not built) |
| [quest.md](quest.md) | `QUEST-`: the reference page (Quest in a skinned game) |
| [chat.md](chat.md) | `CHAT-`: the chat page and its suggested questions |
| [guides.md](guides.md) | `GUIDES-`: the player's own guide tab |
| [settings.md](settings.md) | `SETTINGS-`: Settings and plugins |
| [notices.md](notices.md) | `NOTICE-`: where Mabel says it is busy, what waits on the player, and what it says over a page (#818) |
| [spoilers.md](spoilers.md) | `SPOILERS-`: the per-game spoiler level, every page's "?" and Reveal, the chat's filter |
| [netcmd.md](netcmd.md) | `NETCMD-`: reading a game through RetroArch's network commands (macOS's route; not started on Windows) |
| [windows-memory.md](windows-memory.md) | `WINMEM-`: reading an emulator's memory on Windows, through koffi |
| [unity-mono.md](unity-mono.md) | `MONO-`: reading a Unity game's Mono objects by class and field name (#297) |
| [os-processes.md](os-processes.md) | `OSPROC-`: the OS layer's process view, and what an OS can't do (#28) |
| [os-dirs.md](os-dirs.md) | `OSDIR-`: the OS layer's folders and IPC endpoint, and the Windows named pipe's ACL (#28; 01-06 built, the pipe not) |
| [os-network.md](os-network.md) | `OSNET-`: the OS layer's network view: adapters, what the PC is, the port probe (#28) |
| [os-desktop.md](os-desktop.md) | `OSDESK-`: the OS layer's desktop view: opening a page, direct attach, the tray, the uninstaller (#28) |
| [network-access.md](network-access.md) | `NETWORK-`: who can connect, this computer or the network too (Settings' switch) |
| [pairing.md](pairing.md) | `PAIRING-`: https on the network, the landing page, paired devices, the first device to load Mabel as the primary, and Factory reset (#17, #194; https, the landing page, pairing from the PC's page and the first-device claim built; the install opening the PC's page for the install's own command built; Factory reset and the first-boot notice not) |
| [only-paired.md](only-paired.md) | `PAIRING-69` to `PAIRING-82`: only a paired device gets in; what an unpaired device may reach, the short code, moving the primary device, and where the old words are (#929; spec only, not built) |
| [windows.md](windows.md) | `WINDOWS-`: game folders on Windows, and the tester's zip |
| [plugin-files.md](plugin-files.md) | `FILES-`: the files a plugin's asset code reads, declared and shown to the player; Windows' moved folders and Steam anywhere (#38; not built) |
| [game-folder.md](game-folder.md) | `GAMEDIR-`: the running game's own folder, offered for map building once the player agrees (#310) |
| [windows-tray.md](windows-tray.md) | `TRAY-`: Mabel in the Windows tray, with no window |
| [windows-installer.md](windows-installer.md) | `INSTALLER-`, `DISC-`: the Windows installer, and the game disc found by itself |
| [linux-install.md](linux-install.md) | `LINUXINSTALL-`: the one-step Linux install (#23; the stub, its checks and the installer in the tarball built; updating itself (#1436), uninstall and the Steam wrappers not) |
| [steam-entry.md](steam-entry.md) | `STEAMENTRY-`: one Steam entry that opens the app at Settings with no browser bars, and Settings by keyboard and gamepad, in two sizes (#1025; spec only, not built) |
| [uninstall.md](uninstall.md) | `UNINSTALL-`: uninstalling Mabel from its own page in Settings |
| [spec-trace.md](spec-trace.md) | `TRACE-`: the trace of criteria to tests reads ids of three or more digits and prefixes with digits, and fails on one it can't read |
| [updates.md](updates.md) | `UPDATES-`: signed tester builds, and the updater that checks them |
| [first-run.md](first-run.md) | `FIRSTRUN-`: the first run: one button to connect a phone, two questions to play (#727; spec only, not built) |
| [theme.md](theme.md) | `THEME-`: game skins, colours and contrast |
| [readme-players.md](readme-players.md) | `README-`: the README for players, where its games are listed, AI statement and credits (#313) |
| [site.md](site.md) | `SITE-`: the Pages site's front page, which sells Mabel (#86) |
| [demo-page.md](demo-page.md) | `DEMO-`: the live demo page on GitHub Pages (#24; seam, static build and page shell built; engine not) |
| [reports.md](reports.md) | `REPORTS-`: the problems the PC records, and the report the tester sends |
| [audit.md](audit.md) | `AUDIT-`: the nightly dependency audit and its issues (#225) |
| [mutation.md](mutation.md) | `MUTATION-`: the nightly mutation run and its score floor (#178) |
| [check-and-commit.md](check-and-commit.md) | `COMMIT-`: what `yarn check-and-commit` refuses before it runs the check (#207) |
| [game-support.md](game-support.md) | `SUPPORT-`: a game's support record, `plugin/<game>/support.json` (#427 part A) |
| [plugin-template.md](plugin-template.md) | `TEMPLATE-`: what a new plugin repo starts with (#179) |
| [plugin-claude-sync.md](plugin-claude-sync.md) | `PCSYNC-`: `yarn plugins:claude --write --commit`, the synced agent files committed and pushed per plugin repo (#176); the core's own copies and the files that move with them (#658) |
| [identity-check.md](identity-check.md) | `IDENT-`: `tools/identity-check.mjs`, the commit identities `.mailmap` declares (#224) |
| [plugins-separate.md](plugins-separate.md) | `PLUGINS-`: our plugins leave the core and come with the installer as separate downloads (#547, #36; design only, not built) |
| [plugin-games.md](plugin-games.md) | `GAMECODE-`: each game of a plugin in a file of its own, opened when it runs (#1249; design only, not built) |
| [plugin-loading.md](plugin-loading.md) | `PLUGINLOAD-`: when a plugin's code is opened and closed, and the reader's open step (#339; step 1 built, the rest not) |
| [release-plugins.md](release-plugins.md) | `RELPLUG-`: what `yarn release-plugins` refuses before it waits for a quiet machine (#241, #245) |
| [release-page.md](release-page.md) | `RELPAGE-`: a release's page on GitHub, from notes written before the tag, and what stops a release whose notes don't fit it |
| [remote-check.md](remote-check.md) | `REMOTE-`: `check-and-commit --remote`, the full check on the gaming PC |
| [named-conditions.md](named-conditions.md) | `NAMEDCOND-`: a pack's named conditions and `{ ref }` (#242) |
| [result.md](result.md) | `RESULT-`: the sdk's shared `Success`/`Failure` and `guardSuccess` (#235) |
| [freshness.md](freshness.md) | `FRESH-`: the 7-day install age gate and the nightly list of dependencies with older updates (#226) |
| [browser-check.md](browser-check.md) | `BROWSER-`: an old browser, or one with no JavaScript, gets a message in place of a blank page (#899) |
| [csp.md](csp.md) | `CSP-`: the page's Content-Security-Policy and Trusted Types (#231) |
| [overlap.md](overlap.md) | `OVERLAP-`: `mabel-plugin overlap`, the check of guide text against its sources (#209) |
| [strict-typescript.md](strict-typescript.md) | `STRICT-`: every package compiles with `tsconfig.strict.json` (#235) |
| [sdk-changes.md](sdk-changes.md) | `SDKCHG-`: an sdk change adds `packages/sdk/changes/<ticket>.md`, not a README bullet |
| [ignored-result.md](ignored-result.md) | `IGNORED-`: the lint rule on a dropped call result, and what a `void` drop needs (#235) |
| [assets.md](assets.md) | `ASSETS-`: replacing a file the daemon is also sending, on Windows (#918) |
| [sdk-reach-lint.md](sdk-reach-lint.md) | `SDKREACH-`: lint for a `debug` import or a spread argument in the sdk files a plugin bundle reaches |
| [licence.md](licence.md) | `LICENCE-`: what is GPL, what is MIT, and the licence texts that ship |
| [principles.md](principles.md) | `PRINCIPLES-`: `PRINCIPLES.md`, its links, the rule agents work to, and the scan for writes to another process (#318) |
| [placeholders.md](placeholders.md) | `PLACEHOLDER-`: the check that fails on a placeholder left in docs, rules and skills (#270) |
| [stray-merge.md](stray-merge.md) | `STRAY-`: the PR check that fails a merge of `main` that changed a file by hand outside a conflict (#321) |
| [review-gate.md](review-gate.md) | `GATE-`: the `review-gate` commit status: a PR's head has the owner's `ready` review (#182) |
| [display-name.md](display-name.md) | `BRAND-`: the product's display name, written once per package and held by a test (#904) |
| [spec-next-id.md](spec-next-id.md) | `SPECID-`: `yarn spec:next-id`, the next free criterion id across open branches, and its `--check` for ids two branches took |
| [pack-show.md](pack-show.md) | `PACKSHOW-`: `tools/pack-show.mjs`, a developer's command that shows a pack's pages from saved states on a daemon of its own, one sheet per screen size (#1189) |
| [memory.md](memory.md) | `MEMORY-`: the cap on V8's new-object space, one value for every way of starting Mabel (#339) |
