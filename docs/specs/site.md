# The Pages site's front page

The maintainer, 2026-12-19 (#86): "we need a split, we need a page to sell it, and another page to
demo it, the page to sell it should include all the features, the selling points & somewhere on
that page should be a demo online button with freedoom". The front page is at the site's root;
the live demo (`demo-page.md`) moved to its own folder, `demo/`.

## Design calls made while building (2026-12-19, for the maintainer's review)

- **Plain HTML and one sheet, no script.** The page is written by `tools/build-site.mjs` from
  `tools/site/page.mjs` and `tools/site/site.css`; its policy allows no script at all. It needs
  none, and a page with none is fast and has nothing to go wrong.
- **The app's own look, referenced, not copied.** The sheet starts with the first `:root` block of
  `packages/web/src/styles.css` (the stock theme's colours and fonts), taken at build, and the
  app's self-hosted fonts are served beside it.
- **The pictures are taken at build, never committed.** `tools/site-shots.mjs` opens the built demo
  in a phone-sized headless browser with the engine and the plugin's live code left out, so the
  app shows the demo's recording of Freedoom's first level (BSD), and saves the Map (Render, Outline,
  tilted, following), Inventory, Missions and Chat pages. Freedoom is the only game in them
  (`data-licensing.md`). A build without the pictures fails the page check.
- **Every claim is something that ships.** Each card names its sources in `page.mjs`. What is
  newer or narrower is said so: Windows reads PlayStation games, and two PC ports in releases after
  2.4.2, and the self-update is the
  Windows build's. macOS is ruled out (2026-12-18) and is not named.
- **A section per tab (2026-12-20, #95).** The maintainer: "sell the tiltable maps and the map
  outline on the front page, and sell each tab". The Map's section shows Tilt, Render, Outline or Hybrid,
  and Follow side by side, each its own picture; Inventory, Missions, Ref and Chat each sit beside
  theirs. Tilt and Follow are pictured with Follow on, close in, where the level reads; Outline as
  the whole level, to set beside the Render picture at the top. Tilted, the Map draws the level in
  3D whichever mode is picked, so Tilt is pictured with Render on.
- **The pictures' plugin is the released one.** The recording the pictures show is taken with the
  plugin release `plugins.lock.json` pins, so its map is built with that release's asset code
  too, the one a player installs, even where the Pages build's live demo runs another commit's
  (`tools/demo-plugin/COMMIT`). Doom's level rows in Missions are built by the asset code.
- **Ref has no picture.** Doom's plugin has no Ref pages, so Ref is told as other games have it,
  with nothing said of Doom and no other game's art.
- **The Chat picture stops above the panel's foot.** There the demo says its chat is off (the
  demo's words, not the app's), and the app would show its question box. The Doom plugin's
  suggested questions, which the demo doesn't show with its chat off, are quoted in the words
  beside it, and the picture tool finds them in the pack's data first.
- **Old links.** The demo used to be the site's root: that address now opens this page, whose
  first button opens the demo.

## Design calls made for the five questions (2026-12-23, #312, for the maintainer's review)

The maintainer, 2026-12-23: "just write them, I wrote the ticket for you, I trust you and your
calls I will review in the morning". The wording of the table, the install steps, the first ten
minutes, the safety text, the Ship of Harkinian page and the AI statement is the writer's own, in
plain words, each sentence tied to something that ships. A new player asks five things, and the
page answers them in this order: does it work with my game (the table), does it work on my PC
(the line above it), how do I install it, is it safe, what will I see (the tabs, as before).

- **The released version is the one the page speaks of.** The page is built from `main`, which
  runs ahead of the release a player downloads (on 2026-12-23: 742 commits and every plugin pin).
  A claim true of `main` and not of the release would mislead, so the support table is the data of
  the plugins the latest release carries (`tools/site/support.json`, made by
  `tools/site/support-refresh.mjs` from the release tag's `plugins.lock.json` and each plugin's
  README files at the tag it pins), and what the page says of the app and the daemon is checked
  against the release's own words (the labels were looked up in `v2.4.2`). A test fails when the
  file's release is not the one `package.json` names, so a release bump cannot leave it behind.
- **"Seen working" means the plugin's own record says so.** A build's `verification` in its
  README's frontmatter (`memory-offsets.md`, "What each verification label means"): `live_played`,
  `live_route` and `tas_verified` each name a run checked against the game's screen, and
  `shared_save` a saved game shared online that was loaded (the page says so); `attract_only` and `unit_only` do not (the same file: nothing above them ships "as
  verified"). Only a game with a build of the first four is in the table, and its cell says which,
  in words. The rest are counted, not named.
- **The Windows column is a short record kept by hand.** The plugins' support data has no field
  for the operating system, so it cannot say what was seen on Windows. `WINDOWS_SEEN` in
  `tools/site/support.mjs` names each game whose memory was read on Windows, with where that is
  recorded; today Castlevania: Symphony of the Night (#21, `windows-memory.md`), and
  Ship of Harkinian and 2 Ship 2 Harkinian with the versions read (`windows-games.md`, "Seen on
  Windows"). A test fails for a game in it that is not in the table, and for a PC game that is not on
  the core's list once the list has an entry. Every other row says "Not seen yet". A platform
  field in the support schema would replace the record (not done: the sdk is published).
- **Install is what the release holds, no more.** The one-step Linux installer (#23,
  `linux-install.md`) is in `main` and not in any release (`v2.4.2` has no `deploy/linux`), so the
  Linux card gives the README's steps and says plainly that no one-line installer exists yet. The
  Windows card is the Setup program, as `deploy/windows/README-tester.md` has it.
- **The first session uses only what the release has, and promises no time.** The epic's goal of ten minutes (#308) is not yet measured with players, so the section is "What happens the first time" and says no number of minutes except what the app itself takes. The first-time "Read <game>?" question
  is in `main`, not in `v2.4.2`; the page says nothing of it. On Linux, starting the game through
  GameSlate is the player's yes to reading it (the README); on Windows GameSlate opens only
  RetroArch and DuckStation, and the PC games on its own list once the player has said yes
  (WINMEM-02, WINGAME-01).
- **Safety says what the code does, and what it tells the other end.** A fetch tells the server
  the PC's internet address, as any download does; the page says so once, and lists every fetch it
  knows of: plugins added and their zips, the hourly check (Linux only: the Windows build has no
  timer, UPDATES-17, and re-reads the lists when Settings is opened, which on any system re-reads
  added plugins' manifests), the two pinned source downloads of Ship of Harkinian (no sizes, which
  the tracked manifest does not give), GameSlate's own releases, a saved guide site, and the
  developer command `gameslate drive`'s BizHawk download. The anti-cheat sentence is a project rule
  for which plugins are built, not a check in the code, and `gameslate drive`, which can press keys into a
  window, send RetroArch a command, pause a program, write to an emulator it starts and put a save into an emulator's own profile, is named
  beside "only reads" (as PRINCIPLES.md, #343, and the code say; the README's "never touches your
  running game" is wider than the code, raised on #342).
- **Ship of Harkinian has a page of its own**, `shipofharkinian/`, because it is the game the
  first ten minutes are being made for (#308) and its version matters (the plugin in 2.4.2 reads 9.1.2; the
  current release, 9.3.3, is read in releases after it, gameslate-shipofharkinian#6). It speaks of the released plugin (0.8.10
  in `v2.4.2`), not of later ones.
- **The AI statement** is in the footer's section "How AI is used here" on the front page, in the
  README's words, paragraph for paragraph and bullet for bullet, links shown as their labels (#313,
  read from its branch `docs/313-readme` at 62a5a39 on 2026-12-23), with its counts "as of 23
  December 2026". The README's section landed with #342; a test compares every paragraph and
  bullet with it, and fails when one differs or the section is missing.
- **What the support data's check does not cover.** A wrong build label or verification in
  `tools/site/support.json` is caught only by `support-refresh.mjs` (needs the network): the tracked
  plugin manifests are a newer plugin version than the release's and hold no verification. Offline
  the test checks the data's shape (known labels, a game once, a path), the plugin ids and
  versions against the release tag, and that the page shows each row as the data has it.
- **Pictures stay Freedoom and GameSlate's own screens** (#306 is the maintainer's decision). The
  new sections have none.

## Fields that leave the browser

None. The page has no script and no form, and loads only its own origin's files.

## Criteria

- **SITE-01** The site's root is the front page and the live demo is at `demo/`; the front page's
  first button, "Try the live demo", opens the demo and is in the first screen at 1440 and at 390
  px wide. The demo's header links back to the front page (its "GameSlate", 44 px tall, the way back on a phone, and "About GameSlate" on a wider screen).
- **SITE-02** The front page names every feature that ships, in the app's own words: the Map
  following you, Inventory and Missions, your own guide in a tab, Ref, the hint chat with your own
  key, spoiler levels, phones and tablets on the home network, nothing about the player leaving the PC but what Chat sends (no sentence claims more), and what the daemon fetches, a plugin per
  game and console, signed updates, Windows and Linux. It never names macOS.
- **SITE-03** It says how to get GameSlate (the latest release, for Windows and for Linux, and the
  README's install steps) and links the source.
- **SITE-04** It is held to the demo's rules (DEMO-08): a policy `<meta>` as the first element of
  its `<head>`, allowing its own origin only and no script; no script element; no request leaves
  its origin; nothing is stored. Checked in a browser at 1440 and 390 px.
- **SITE-05** Its pictures are of the real app reading Freedoom, taken from the built demo at build
  time (never committed): each has a text alternative and loads.
- **SITE-06** It looks like the app: the stock theme's colours (the first `:root` block of the
  app's stylesheet) and the app's own fonts, self-hosted; every link in its bar and its footer and every button is at
  least 44 px tall (links inside a sentence are the exception WCAG allows); body text has a
  contrast of at least 4.5:1 with its background; nothing runs off the side at 390 px; the hero's text starts at the sections' left edge, with room under the bar.
- **SITE-07** The front page has a section for each of the app's tabs, by the tab bar's names and
  in its order: Map, Inventory, Missions, Ref and Chat, each saying what the tab does. Each but Ref
  has its own picture of the app on that tab reading Freedoom, and each picture loads at 1440 and
  390 px. Ref, which the Doom plugin doesn't fill, has no picture and says nothing of Doom.
  _(the maintainer, 2026-12-20, #95)_
- **SITE-08** The Map's section sells Tilt, Render, Outline or Hybrid, and Follow by the toolbar's own
  words, each with a picture of the Map in that state: tilted (the button reading its angle),
  Outline picked, and Follow on. The picture tool presses the toolbar's own buttons, by their
  titles, and takes no picture until each reads as the picture says. _(the maintainer,
  2026-12-20, #95)_
- **SITE-09** What the page quotes of a tab is on it: Missions' rows ("Secret" beside its numbered square, with
  "About 8 m north-west of the Strength Symbiote" under it, the exit, On Map) are on the Missions tab the picture
  shows, and Chat's suggested questions ("Where is the blue key?", "How do I reach the exit?")
  are in the pack's data the demo recorded; the picture tool takes no picture of a tab missing
  one (words only a screen reader gets don't count). Ask Guide is not among them: the demo's chat is off (DEMO-06, CHAT-13), so its ask buttons are not drawn. The Chat picture stops above the demo's note that its chat is off. _(#95)_

- **SITE-10** Near the top, after the hero and before any tab's section, a "Does it work for me?"
  section holds a table whose columns are Game, Version, Linux and Windows. It lists every game
  whose plugin data (`tools/site/support.json`) has a build verified `live_played`, `live_route`,
  `tas_verified` or `shared_save`, and no other (a shared save's cell says a saved game was loaded, not played); a row's Version cell lists those builds' labels
  as the data has them, and its Linux cell says, build by build, how each was seen. A game
  appears once; the page counts, and does not name, the games left out. A test reads the page's
  table and fails when any row differs from the data.
- **SITE-11** The Windows column says "Not seen yet" for every game but those in `WINDOWS_SEEN`,
  each of which is in the table and says what the evidence is: a PlayStation game's is RAM-anchor
  measurements and a title-screen read, not a plugin run; a PC game's names the versions read and
  the first release that reads them, and the game is on the core's list of Windows programs. The section also
  says which PC it needs (Windows and Linux on x86-64, and a phone or tablet on the same network)
  and that Windows reads PlayStation games and, after 2.4.2, those two PC ports only.
- **SITE-12** `tools/site/support.json` is the support data of the release it names: its
  `release` is `v` and `package.json`'s version, and where that tag is in the checkout its plugin
  ids and versions are those of the tag's `plugins.lock.json`. `tools/site/support-refresh.mjs`
  writes it from the tag and the plugins' READMEs at their pinned tags; the page's build and every
  test read the file and never the network.
- **SITE-13** The install section gives, per system, the shortest path the release holds: the
  Windows Setup program's steps, and the Linux archive's steps with the README's link. It says
  that no one-line Linux installer exists yet, and shows no `curl` line or `install.sh`.
- **SITE-14** A section "What happens the first time" lists the steps in order: install, open GameSlate
  on the PC, let the phone connect and add it, start the game, build the maps (which takes
  minutes), then the map follows the player. Every label it puts in quotes (the switch, the
  buttons, the banner) is a string of the app's own source, and in the release.
- **SITE-15** A section "Is it safe?" says: GameSlate only reads the game you play, apart from the
  developer command `gameslate drive` (the Linux read opens the process's memory read-only; the
  Windows read asks Windows for read and query rights only); that no plugin is for a game with
  anti-cheat, as a project rule and not a check in the code; it has no account; it lists every
  fetch it knows of (a plugin added by URL and its zip, the update check: about hourly on Linux, on
  opening Settings, and in the Windows build only then; the two pinned source downloads of Ship of
  Harkinian when its maps are built; GameSlate's own releases on Windows with updates on and daily;
  a guide site's frame header and icon when one is saved; `gameslate drive`'s BizHawk download, only when asked to run a game in BizHawk) and
  Chat only when used, which sends a note only when the player taps Ask AI on it; that a fetch tells the other end the PC's internet address; and that a
  problem report leaves only when the player taps "Open on GitHub". The two read-only facts are
  checked against the source. The page's "Private unless you ask" and "Signed updates" answers say the
  hourly check is Linux's (Windows: on opening Settings), that the Linux download has a checksum and not
  a signature, that Windows self-updates are signature-checked while its installer is not signed yet,
  and that the few downloads tell the other end the PC's internet address.
- **SITE-16** `shipofharkinian/` is a page of the site, under SITE-04's rules, saying: the
  versions of Ship of Harkinian and 2 Ship 2 Harkinian seen working (from the data, with Linux as
  the system; the lede covers Majora's Mask too), which versions releases after it read on Windows
  (`WINDOWS_SEEN`'s), that other versions, 9.3.3 among them, are not supported in that release, and
  which of them releases after it read on Linux (`LINUX_LATER`); what it shows; what it does not track yet; and how to report a problem. It names no version it
  does not read, and every version it names as read is in the data, `WINDOWS_SEEN` or `LINUX_LATER`. The front
  page never says a version that a later release reads isn't supported.
- **SITE-17** "How AI is used here" says that most of GameSlate is written with AI (Claude Code,
  Anthropic's coding assistant); that commits carry a `Co-Authored-By: Claude` line; that the
  maintainer directs the work and approves each release; what stands between AI-written code and
  a release; that this does not mean the code is free of mistakes; and that the hint chat is an AI
  too and can be wrong. Every paragraph and bullet is the README's words (#313), compared by a test
  once the README has the section (see the pending marker above).
- **SITE-18** The new sections read on a phone: at 390 px nothing runs off the side, the table's
  rows stack (each cell named by its column), every new link and button is at least 44 px tall,
  and `shipofharkinian/` passes the same checks as the front page. _(offline UI check)_
