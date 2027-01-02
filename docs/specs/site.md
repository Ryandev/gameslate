# The Pages site

The site on GitHub Pages, at [playwithmabel.com](https://playwithmabel.com/): a front page that sells the app, a page a game, and the pages a tap from
them. The live demo (`demo-page.md`) is in its own folder, `demo/`. The front page is the one the
maintainer approved, words and look, on 2026-12-28 (#428, whose comments hold every decision; a later
one wins). `tools/build-site.mjs` writes it all from `tools/site/`.

## The pages

| Address | What it is | Made by |
|---|---|---|
| `/` | The front page, a screen a section: the opening, the tabs, the games, read-only by design, the install, quick answers with the footer | `page.mjs` |
| `games/<game>/` | One game: what it runs on, what was checked, its pictures, every feature. The front page opens it in a window | `game-page.mjs` |
| `faq/` | Questions a player asks, in groups, each closed until opened, with a short answer | `faq.mjs` |
| `warning.html` | Why a phone shows a warning, and what to press | `warning.mjs` |
| `shipofharkinian/` | The Ship of Harkinian page | `soh.mjs` |
| `install/`, `games/`, `help/`, `discord/` | Short addresses that go on by themselves (SITE-59) | `short.mjs` |

## Decisions

- **The approved page, not the app's look** _(the maintainer, 2026-12-28, #428)_: a printed game
  manual, white paper, heavy black Jost, red rules, square corners. It replaces the app's own colours
  and fonts of 2026-12-19 (#86). The app's name for a tab and the site's differ in two places by the
  maintainer's word (2026-12-26): the site says **Items** where the app says Inventory, and
  **Manual** where it says Ref.
- **Plain HTML first.** Every word is in the page. Three scripts of the site's own add to it:
  `site.js` (the film, the arrows, a window for a game, the help's tabs), `systems.js` (the list by system), `play.js` (the demo in
  place) and `faq.js` (a link to a question opens it). With scripts off a game opens its own page, the help shows all three tabs one under the
  other, and the demo is a link.
- **A game's window is that game's page.** The script fetches `games/<game>/` and shows its article,
  so there is one text, and a game has an address to share.
- **The demo in place is the demo.** Its app shows no cog, as nothing there can be set, and nothing of
  the frame shows until its page is clear. "Try it" puts `demo/?stage` in a frame over the drawn
  television and tablet: the demo page with all but the game's screen and the app hidden. Nothing
  of its 31 MB is fetched before the press. A phone or a small window gets a link to the demo instead.
- **What is worked out, and what is kept by hand.** The games, stars, feature lists and "Verified"
  tables come from the plugins' records, each plugin's at its own newest release (SITE-10), through the sdk's own rules. By
  hand (`games.mjs`): which system a plugin's games are for, what they run in and where to get it,
  as no record says so yet.
- **A record in the old form** (a README's table, which names fewer features) says nothing of the
  rest: what it does not name is left out of the game's list and of its stars, neither "yes" nor "not
  yet", until the game has a `support.json`.
- **Windows words follow the app.** The approved "PlayStation games" is on the page only while the
  app asks about a game in an emulator there before it reads it (#1027), and the site is not
  published while it doesn't (SITE-28).
- **Pictures** _(the maintainer, 2026-12-27)_: one credited picture of each game may be shown, and
  the maintainer sees each before it is uploaded. None is in this repository. Freedoom's are the
  opening's film, a still and Doom's own page. The front page's tabs each show another game
  _(the maintainer, 2026-12-29)_.
- **Questions, not every detail** _(the maintainer, 2026-12-29: "its vague and highly specific at the
  same time, reads better as a 'FAQ' with collapsed accordians for each question/answer")_. `faq/`
  replaced `details/`. An answer is the plain answer first and only what a player needs. The exact
  facts it had are in the repository, where they are kept once and held by the same tests, and the
  answer links them: what is read, fetched and sent and how updates are checked in `docs/safety.md`,
  what Windows reads in `docs/install-windows.md`. The AI statement and its figures
  are in `docs/how-ai-is-used.md`, which the short answer doesn't link. Opening one question leaves
  the others as they are, so answers can be compared.
- **Mabel is the release that is out; the games are the plugins'.** `main` runs ahead of what a player
  downloads, so what the page says of Mabel itself is the newest release's (SITE-52). The games, their stars
  and the versions come from each plugin's own newest release, with no new Mabel _(the maintainer, 2027-01-01:
  "changes to plugins should be reflected in the gh-pages without a new core version"; until then the games
  were those the newest Mabel was built with)_. What that Mabel can't bring yet says so (SITE-53).
- **The Ship of Harkinian page is read against its plugin** at the version `READ_AGAINST` names
  (`soh.mjs`). Its lists are written from the plugin's own record (both games' README and
  `support.json`), and a person or an agent reads that record again at each Mabel release that brings a
  newer plugin; between them the page says which version its lists are from (SITE-20). Why: on 2026-12-28 the page still described 0.8.10, 38 patch versions back.
- **What the support data's check does not cover.** A wrong label or verification in
  `support.json` is caught only by `support-refresh.mjs`, which needs the network. The games published are
  read from the plugins' releases by the same code, so that file is what a build to look at shows, and what
  the release it names brings (SITE-53).

### The approved words that changed

Each was true when written, or nearly. The page has the second column.

| Approved | On the page | Why |
|---|---|---|
| Only your PC can see it until you connect a phone. Only devices you add can install plugins or build maps. | Only your PC can see it until you connect a phone. A device you haven’t added sees nothing of your game. | A device that isn’t paired is shown nothing (#929) |
| Press **Connect a phone or tablet** there, and scan the code with it. | … scan the code with your phone. Then press **Add a device**, and type its eight digits on the phone. | The code only connects; the digits pair it (PAIRING-141, in 2.5.0) |
| Tap **Games**, then your game, then **Build**. | Tap **Supported games**, then your game, then **Build** or **Review files**. | The row’s name in the app, and its button before the files are agreed to |
| PlayStation games so far (Windows) | PlayStation games, 2 Ship 2 Harkinian and Ship of Harkinian so far | Both ports are read there since plugin 0.8.50 |
| mabel-plugin init | mabel-plugin init mabelguide-mygame --id mygame --name "My Game" | The command needs all three |
| 39 games supported | Counted from the records: every game of the plugins' newest releases, once each, tested or not (74 on 2027-01-01) | SITE-10 |
| Every game is a plugin, and you can add one at any time without waiting for a new version of Mabel. | Any game can be added. Each one is a plugin, so there’s no waiting for a new version of Mabel. | The maintainer, 2026-12-30 |
| … your phone, your tablet or a spare monitor can show it. | … your phone, tablet or spare monitor can show it, or all of them at once. | The maintainer, 2026-12-30 |
| Know where to go and what you’ve missed, without spoilers. Live on your phone, tablet or any second screen, while you play on your PC. | Your missing game guide. See where to go and what you’ve missed, without spoilers, as you play along. | The maintainer, 2026-12-30: say what it is |
| Your game · Your own second screen | Mabel on your second screen, under the tablet alone | The maintainer, 2026-12-30 |
| Play it now · A real game, live in your browser. No install, no sign-up, about 31 MB. | Try it* · *A real game, live in your browser. No install, no sign-up, ~31 MB. | The maintainer, 2026-12-30: the line reads as the button’s |

## Before the site is published

A merge to `main` publishes the site and shows the README, so these come before that merge:

- The AI answer names no mutation tests until their nightly run has passed on `main` (#1121). It had
  failed every night by 2026-12-29; a run by hand passed on 2026-12-30. The line that was approved,
  "Nightly mutation tests, which look for weak tests.", goes back once a night has.
- [x] The nightly audit's last run passed (2026-12-30).
- [x] The maintainer has seen the tabs' pictures (2026-12-30).
- [x] They are in `mabelguide/site-pictures`, and `COMMIT` in `tools/site/fetch-tab-pictures.mjs` is
  its commit (SITE-38): until it is, the workflow stops before it builds.

## Fields that leave the browser

None. No page has a form, stores anything or loads anything from another address.

## What the site's build asks, and of whom

| What goes out | Who controls it | Who receives it |
|---|---|---|
| The newest release, its `manifest.json` and its games' records, of each repository in `plugins.lock.json`, and of Mabel's: the addresses | the core | GitHub |
| The run's own read-only token, to GitHub's API and no other address | GitHub | GitHub |
| `made-from.json`: the version of Mabel and of each plugin, all public | the core | whoever reads the site |

What comes back is a plugin's: data, read by the sdk's schemas and escaped (SITE-56), never run.

## Criteria

- **SITE-01** The site's root is the front page and the live demo is at `demo/`. The first button of the
  front page plays or opens the demo and is in the first screen at 1440 and 820 px wide (on a phone it
  comes under the two pictures, as approved): "Try it" where the page can play it in place
  (SITE-25), else a link, "Try it*" too, which on a touch screen reads "Watch the demo". Under it the page says how much is downloaded; an
  asterisk after the label leads to that line, and a screen reader gets the line as the button's description
  and no asterisk. The demo's header links
  back to the front page (44 px tall, the way back on a phone, and "About Mabel" on a wider screen).
- **SITE-02** Under the headline, on one line where there is room and with no word left alone where there isn't, the opening says
  "Your missing game guide. See where to go and what you've missed, without spoilers, as you play along." The tablet
  is captioned "Mabel on your second screen", and the television has no caption. The front page names what ships, a feature a tab (SITE-07), read-only by design, and
  Windows and Linux. macOS is named only to say no, with the reason, and that a Mac can be the second
  screen. No sentence says nothing leaves the PC without naming Chat.
- **SITE-03** It says how to get the app: the first step has one button, "Get Mabel", for Windows and Linux alike,
  which opens the popup of SITE-50 and, with scripts off, the latest release. It says that Windows is in testing, and
  the page links the source. _(Until 2026-12-31 there were two buttons, "Linux" and "Windows"; the maintainer:
  "drop the seperate windows/linux buttons for one button")_
- **SITE-67** Step 3 of the front page's three, "Play", has one more line: "On Linux, start it through Mabel", a link to
  the answer "How do I start a game with it?" (`faq/#start`). That answer gives the line for a game in Steam and the
  one for a PC game outside it, each with its folder (LINUXINSTALL-79). Why: a newcomer on Linux started their
  game from its own icon, as the step said, and waited six minutes. _(#1618, 2027-01-02)_
- **SITE-04** Each page's policy `<meta>` is the first element of its `<head>` and allows the site's own
  origin only. Its scripts are the site's own files, none inline. No request leaves the origin and
  nothing is stored. A link that leaves carries no referrer. Checked in a browser at 1440 and 390 px.
- **SITE-05** Every picture of the app is of the real app, has a text alternative and loads. Doom's and
  the install section's are Freedoom's, taken from the built demo at build time on a
  phone's and a tablet's screen (never committed). The tabs' are other games' (SITE-07).
- **SITE-06** The look is the approved page's: Jost, served by the site with its licence, on every
  page. Every link outside a sentence and every button is at least 44 px tall; the pages to read are set
  at 20 px; body text has a contrast of at least 4.5:1 with its background; nothing runs off the side at 390, 820 or 1440 px.
- **SITE-07** The front page has a page for each of the app's tabs, in the app's order, and two more:
  Map, Items, Missions, Manual, Chat, Your guide, Plugins. The bar above and the dots below move to one,
  and a swipe moves both. Every tab has one frame of one size, so nothing moves from one to the next (but for a phone's heights, SITE-41).
  Plugins has the command that starts one in it; each other shows the app beside a different game, never
  Freedoom, with that game's credit under it: a tablet's screen, or a phone's on a phone where the
  tablet's words are too small to read. The pictures come from the folder `MABEL_SITE_PICTURES`
  names, not the repository (`tab-pictures.mjs`; SITE-38 says where the published ones come from). With a folder that lacks one the build stops; with no
  folder it says so, and the frame holds the picture's words. _(the maintainer, 2026-12-29: "a nice mix
  of screenshots different ones across all the tabs, not all freedoom (infact no freedoom here)")_
- **SITE-08** A picture of Doom's Map shows the whole level, drawn, flat and not following: the picture
  tool reads the toolbar's own buttons, by their titles, and takes none until each reads so. _(Until
  2026-12-29 the Map tab's picture was the demo's, tilted; #95)_
- **SITE-09** What a picture taken from the demo must show is on it before it is taken: Missions' "Reach
  the exit" and "On Map"; words only a screen reader gets don't count. _(#95)_
- **SITE-10** The games' list holds every game of our plugins, each plugin as its own newest published release has it
  (SITE-52), and no other, under the system it runs on,
  most stars first; a port that also reads the cartridge or the disc is under both. The heading counts each game
  once, those that need the next Mabel too (SITE-53). Two games of one name on two consoles both have a page. An
  address the newest Mabel brings stays with the game that has it there, whatever another is called since, and the other's has its
  console's name after it. The stars are the sdk's `supportStars`. _(The plugins' newest
  releases, not the newest Mabel's: the maintainer, 2027-01-01.)_ How a game was tested is on its own page (SITE-24). _(Until
  2026-12-30 a game no run of which was checked against its screen was left out, which hid 8 games 2.5.0
  brought; the maintainer asked for the list to be brought up to date.)_
- **SITE-11** What the site says Windows reads is what the app reads there: PlayStation games while the
  app's consent desk takes the first-time question from the emulator reader (`fromEmulator`) and not while it
  doesn't, and the PC games whose records have a
  Windows build that was run and checked, which are those on the core's list of Windows programs, each version. A build nobody has run is in the game's table as untested, and Windows stays "missing". A game's Windows
  mark reads "in testing" or "missing". `faq/`, "Does it work on Windows?", names both and says which
  PlayStation game was tried; `docs/install-windows.md` says the rest (health bars, mods, what wasn't watched).
- **SITE-12** `tools/site/support.json` is the support data of the release it names: `v` and
  `package.json`'s version, or `main` between releases. Where a release's tag is in the checkout, its
  plugin ids and versions are the tag's `plugins.lock.json`'s. It says what that release brings (SITE-53), and is what a
  pull request's or a local build lists; the published list is the plugins' newest (SITE-52; the maintainer, 2027-01-01). `tools/site/support-refresh.mjs` writes it
  from the plugins' records at their pinned tags, for `main` those `origin/main` pins now; the build and the tests read the file and never the
  network.
- **SITE-13** `faq/`, "How do I install it?", gives each system's shortest path: the Windows Setup program's steps, and on
  Linux the one-line install by the release's tag, with the link for doing it by hand.
- **SITE-14** `faq/`, "Getting started", takes a player through the first time, a question a step:
  install, connect the phone and add it, start the game, build the maps. Every label an answer quotes
  is a string of the app's own source, or of the Windows installer.
- **SITE-15** `docs/safety.md`, which the answers under "Safety" link, says: Mabel only reads the game you play, apart from the
  developer command `mabel drive` (the Linux read opens the process's memory read-only; the
  Windows read asks Windows for read and query rights only); that no plugin is for a game with
  anti-cheat, as a project rule and not a check in the code; it has no account; it lists every
  fetch it knows of (the plugins chosen when installing, a plugin added by URL and its zip, the update check: about hourly on Linux, on
  opening Settings, and in the Windows build only then; the two pinned source downloads of Ship of
  Harkinian when its maps are built; Mabel's own releases on Windows with updates on and daily;
  a guide site's frame header and icon when one is saved; `mabel drive`'s BizHawk download, only when asked to run a game in BizHawk) and
  Chat only when used, with all that a question sends, the player's notes among it (CHAT-28); that a fetch tells the other end the PC's internet address; and that a
  problem report leaves only when the player taps "Open on GitHub". The two read-only facts are
  checked against the source. It says too that
  the Linux install line checks the release's signature before it opens the download, that a download
  unpacked by hand has a checksum, and that Windows self-updates are signature-checked while its
  installer is not signed yet. The short answers name each exception themselves: Chat and a problem
  report, downloads that show the PC's address, the developers' tool, and the anti-cheat rule being
  a rule and not a check.
- **SITE-16** `shipofharkinian/` says: the versions of Ship of Harkinian and 2 Ship 2 Harkinian seen
  working, each with its system, from the data; that no other version is read and randomizer files are
  not supported; what it shows; what it does not track yet; and how to report a problem.
- **SITE-17** `docs/how-ai-is-used.md` says that most of Mabel is written with AI (Claude
  Code, Anthropic's coding assistant); that commits carry a `Co-Authored-By: Claude` line; that the
  maintainer directs the work and approves each release; what stands between AI-written code and
  a release; that this does not mean the code is free of mistakes; and that the hint chat is an AI
  too and can be wrong (#313). `faq/`, "Was it made with AI?", says in short that it was, under whose
  supervision, how the work is checked, and that nobody outside has audited it. It has no link
  _(the maintainer, 2026-12-29)_.
  Neither calls the maintainer he or she.
- **SITE-18** Every page reads on a phone: at 390 px nothing runs off the side and every link outside a
  sentence is at least 44 px tall. _(offline UI check)_
- **SITE-19** `tools/site/support-refresh.mjs` stops, naming the plugin, and writes nothing when a
  pinned plugin yields no game's support record; `tools/site/support.json` holds no plugin without
  a game. _(2026-12-28: it had written none for four plugins whose records had moved)_
- **SITE-20** The Ship of Harkinian page's lists were read against one version of the plugin (`READ_AGAINST`), and a
  test fails when the support data of a Mabel release has a later one. When a later one has come out by itself, the
  page says which version its lists are from, and that the later one is out. _(the maintainer, 2027-01-01: the site
  follows the plugins, and no release of one waits for this page)_
- **SITE-21** `faq/`, "Why does it ask to build maps?", says what the app does: Mabel asks, listing
  the files (FIRSTRUN-10), the maps are built while the player plays, the place they are in first
  (MAP-51, MAP-86), and how to build them after a "Not now".
- **SITE-22** On a wide, tall enough window each section fills the screen, and one turn of the wheel or
  a press of an arrow moves one section; a list under the pointer that can still scroll takes the wheel
  first. The arrow up is hidden on the first section and the arrow down on the last. With reduced
  motion nothing snaps, plays, counts up or turns by itself. The number of games is on the page as it is,
  and starts from 0 only once it is in view, so a still picture never says 0 games. With scripts off every word of the page is
  still there to read, and no control that needs a script is shown.
- **SITE-23** The product's name on every page is `PRODUCT_NAME` (`tools/brand.mjs`), one line for the
  rename. `MABEL_SITE_NAME` shows the site under another name; built so, the old name is left only in
  addresses, commands and file names.
- **SITE-24** A game in the list opens a window with its article: who tested it, where it runs, what
  Windows does, where to get what it runs in, the "Verified" table (each version, its system, what it
  runs in, how it was tested), its pictures (SITE-26) and its features, a group a tab, every group open.
  What the game doesn't have is left out, "partly" opens its reason, and what isn't built says "not
  yet". "Human tested" is said only where a record says a person played it, and a game no build of which was run says "Untested" where the others say "Verified". The window closes by its
  button, Escape or a press outside it, and the focus goes back to the game's name. Under the title
  there is a line only where the title doesn't say which game it is: a port's, "The PC version of The
  Legend of Zelda: Majora's Mask". What the buttons under it already say isn't said there again.
- **SITE-25** "Try it" plays the demo on the opening's own screens: the television and the tablet
  come up over the page, each says how its loading goes (in MB, of the 31 the page names), and the real
  game and the real app take their places. The game has the keyboard at once, the screen in use is
  outlined, and the keys for it are written under it. "Exit the game" puts the page back and takes the
  demo's frame away. No file of the demo is fetched before the press. The demo page takes a layout only
  from the page around it, on its own origin.
- **SITE-26** A game's pictures are pages to turn: the game with the app on a tablet and a phone beside it,
  then Map, Items, Missions and Manual, captioned by that word. A view with no picture has no page, and a
  game with none has no gallery and no gap. The group of features a picture is of comes first and is
  marked. The pages turn every 6 seconds, wait under the mouse, and stop for good once the visitor
  picks one, touches, scrolls the window down or moves the focus on. Every set of pictures has its credit
  under it. No picture of a game but Freedoom is in the repository.
- **SITE-27** `warning.html` says what to press on Android, iPhone and iPad, and what comes next, by the
  words of the app's own page for a new device (`packages/daemon/src/tls/landing-page.ts`), why the
  warning comes, when to stop, and how to undo it.
- **SITE-28** The site is published only when it was told the Mabel release that is out and each plugin's newest
  (SITE-52; the maintainer, 2027-01-01), the app reads PlayStation games on Windows, as the approved words say, and the build has the tabs'
  pictures (SITE-07) (`tools/site/ready.mjs`, run on `main` before the build).
- **SITE-29** Quick answers has the page's one button to `faq/`, beside its heading, and
  three tabs, "Fix a problem", "Good to know" and "Does it work with…?", all of one height (but on a phone, SITE-41), moved by a press or the arrow keys, and opened by `#fix`, `#know` and `#works`. The
  chosen one reads white on black with the pointer on it too. The
  labels it names are the app's.
- **SITE-30** The house style holds on every page: nobody is promised anything, no headline ends in a full
  stop, and no page says when it was last updated.
- **SITE-31** Any game can have a **Notes** section, the last thing on its page: what a player should know
  that its features can't say (`tools/site/game-notes.mjs`). A game with none has no section. The two Zelda
  ports' say what their own features do, Randomizer first, then versions, texture packs, cheats, mods and
  Master Quest; their cartridges' say what the cartridge lacks. _(the maintainer, 2026-12-29)_
- **SITE-32** `faq/` is titled "FAQ", with one short line under it, and holds 12 to 16 questions in a
  player's words, under small headings. Each is a native `<details>`, **closed when the page opens**, so
  it works with scripts off, by keyboard and with the browser's own search. Opening one closes no other.
- **SITE-33** A question's whole row opens it, at least 44 px tall, with a visible focus and a mark that
  turns when it is open. Opening one moves nothing sideways and nothing above it. _(offline UI check)_
- **SITE-34** Each answer has an id, and `faq/#<id>` opens it with its question in sight, on arrival and
  when the address changes: by the browser itself where it can, and by `faq.js` where it can't. Every
  link on the site to a question names one that exists.
- **SITE-35** **An answer is short.** It starts with the plain answer, a paragraph of at most two
  sentences and 30 words, and is at most 75 words long, or 90 where it is steps to follow. It holds no commit
  hash, count of commits, developer command, source path or list of versions by release; what it leaves out, it links,
  but for the AI answer (SITE-17).
  "Was it made with AI?" has the longer limit too: its list of checks is what the maintainer asked for
  _(2026-12-29: "a short section")_.
- **SITE-36** Each check that answer lists has its run in this repository: the number of tests is a
  floor the files are above, and a nightly check has a nightly run. That those runs pass is for
  "Before the site is published" above.
- **SITE-37** The drawn device round a picture is at its full size from the start, on every page: each
  kind of device has its own fixed shape, and the picture fills it from the top. Until a picture comes its
  screen is dark, with nothing turning; when it lands nothing moves, and one that never comes leaves the
  frame as it was. No picture runs past the hole in its frame. _(the maintainer, 2026-12-29: "they start with no height & then grow (looks weird)";
  checked in Chromium and WebKit, at 390 and 1280 px, by `node tools/ui-check-frames.mjs`, which a pull
  request that touches the site runs in both; the demo page's check runs its Chromium half)_
- **SITE-38** The published site's pictures of commercial games come from the public repository
  `mabelguide/site-pictures`, which holds nothing else: the front page's 8 for its tabs and up to nine for each game
  listed in `tools/site/game-pictures.json`, by name, at one commit named here, each held to the sha256 kept
  here (`tools/site/fetch-tab-pictures.mjs`). A file that differs or is missing stops the publishing, with
  nothing written. Nothing there is run, and no key is needed, so a pull request's page has them too. Only what the maintainer has seen
  and agreed to is there: the tabs' pictures (2026-12-30), twelve games' (2026-12-31: "sure, upload those
  images") and four more (2026-12-31: "sheet-4.png looks ok"). A view with no agreed picture has no page in its
  game's gallery. A game not listed keeps its page without a gallery (SITE-26).
- **SITE-39** The tool that takes the front page's pictures tells the demo page where the app goes only once the
  page listens, however late its `demo-data.json` comes. _(the lead session, 2026-12-31: sent once as the page had
  loaded, the layout was lost whenever that file came later, and the site couldn't be published)_
- **SITE-40** A wait of that tool that runs out says what it waited for, how far the page was, and the words on it.
- **SITE-41** On a phone (760 px and narrower) the page goes on right under the open tab: each of the front page's tabs,
  and each of Quick answers' three, takes its own height. The tab pressed stays where it was on the screen.
  _(the lead session, 2026-12-31, from the maintainer's asking for a review on a phone: up to 430 px stood empty)_
- **SITE-42** No picture of the front page or Doom's window is over 300 KB, and those of the front page's tabs are all fetched by the time
  the tabs are a screen away, the ones off to the side too. A game's pictures are fetched as its page or window opens.
- **SITE-43** On a phone a game's pictures are one device at a time, each at least half as wide as the window: the
  game over the tablet, then the phone alone for each view (the tablet where there is no phone's). On a
  game's own page the next picture shows at the side.
- **SITE-44** From 360 px up a phone shows all seven tabs of the bar, whole. It shows which is open, so a phone has no row of dots under them.
- **SITE-45** Back closes a game's window and stays on the page. Closed any other way, the window leaves no step
  in the history.
- **SITE-46** On a phone a "partly" line has at least 24 px to press, and 34 where no other is beside it.

- **SITE-47** No page of the site, nor a game's window, asks the site for a picture that is not there. It is served
  below a folder, as GitHub Pages does it. _(the lead session, 2026-12-31: a game's window in WebKit asked for seven)_

- **SITE-48** Each game on the list shows where Mabel reads it: Windows' logo and Linux's penguin, or the penguin
  alone, solid, with no words; a screen reader hears them ("Windows and Linux"). Its own page says so in words, and
  "Linux through Proton" for a game whose only program is a Windows one that the core's list of Windows
  programs doesn't name. It is worked out by the app's own rule (`worksWhere`, SETTINGS-833) from the
  plugins' manifests and that list, and for a console from SITE-11, never typed by hand. A port that also
  reads the cartridge or the disc says each one's own. _(#1313, 2026-12-31: nothing said so before somebody
  installed it; icons, not words: the maintainer, the same day)_
- **SITE-49** Above the list are "All", "Windows" and "Linux", the last two with their icon. One shows only the games
  read there, under the consoles that have any, opened, each with its new number; "All" puts the list back as it
  was. There is none for a version of Windows or a kind of Linux: what Mabel reads doesn't differ between them. With
  scripts off there are no buttons and the whole list is there. _(#1313; the maintainer, 2026-12-31)_
- **SITE-50** The popup is "Get Mabel <version>", for the release the support data names, which on the published site is the
  newest one that is out (SITE-52). "Install" has, for Windows, a button that downloads that
  release's Setup program and what to press when Windows says "unknown publisher", and for Linux the README's line with
  that version, with a button that copies it. "What's new" is that release's `release-notes/<version>.md`, word for
  word and in the order its page on GitHub has it (RELPAGE-15), and a link leads there. All of it is in the page when the site is
  built: opening it asks for nothing. At every width nothing leaves its box, the long line is cut and scrolls inside its
  own, and what is pressed is at least 44 px. _(the maintainer, 2026-12-31)_
- **SITE-51** The popup opens in the games' window from the first step's button and from the icons at the top and the
  foot, "Get Mabel" on every page: from another page they lead to the front page with it open. It closes as a game's
  window does (its button, Escape, a press outside it, Back), with the focus back on what opened it and no step left in
  the history. The copy button says "Copied"; where the browser won't copy, it says "Selected" and the line is marked,
  to be copied by hand.
- **SITE-52** The published site offers the newest release that is out, not the version `main` carries: the popup, its
  "What's new", the Linux line in `faq/` and every download. Before the build, `pages.yml` asks GitHub for
  the latest release (`tools/site/released.mjs`): it must be neither a draft nor a prerelease, hold its own
  `Mabel-<version>-Setup.exe`, and have its notes here. **The games are not that release's:** for each plugin of
  `plugins.lock.json` it asks for that repository's own latest release, in the same way: neither a draft nor a prerelease,
  with its zip and its `manifest.json`, which must fit the sdk's schema and name that plugin and version. Its games are the
  records at that tag, one for each game of the manifest and for no other. When GitHub gives no answer, or Mabel's own release
  doesn't fit, nothing is published, the reason is in the run, and the old site stays. **One plugin's release never stops the site,** whatever goes wrong in
  reading it or making its pages: that plugin is listed as the live site last showed it (its version in `made-from.json`, if that
  release is still out, neither a draft nor a prerelease, read and checked in the same way), or else as the newest Mabel brings it, or else not at all. The run says which
  plugin and why. A game id belongs to the plugin the newest Mabel brings it from, and
  otherwise to the one the live site has it from (`made-from.json`), at whatever version, and one new to both to the first in the
  lock: a release of another that claims it doesn't fit, nor does one whose game has the name of another on the same console
  (SITE-10). The Ship of Harkinian page needs both of its plugin's games, and isn't made when that plugin isn't listed. _(the plugins' own releases: the maintainer, 2027-01-01; one plugin never stops the site: the lead's
  ruling, 2027-01-01)_ What GitHub answers is neither used nor shown before it is known to be a version. A build for publishing that
  wasn't handed the release fails; any other, a pull request's or a local one, takes `support.json`'s games and says so. When a
  release's own run has passed, the site is published again by itself, from `main`'s code; the Release workflow's
  rehearsals and failures publish nothing and never take a waiting deploy's place. _(2026-12-31: for 2 h 40 min the
  site would have offered 2.6.0 while its download was a 404)_
- **SITE-53** Nobody is told they can have what the Mabel on offer can't bring. A game that only a plugin's newer
  release has says "Needs the next Mabel" in the list and on its page. Where the game is there but that release
  adds a feature or a version of it, its page says "Some of this needs the next Mabel.", and the list nothing. The FAQ's "Which games work?" counts the two apart
  while there is such a game ("65 today, and 9 more with the next Mabel"), and gives one number when there is none. The rule: a player has
  a plugin's newest release when the newest Mabel was built with it (or a later one), or when that Mabel was built with
  that plugin, updates its plugins by itself and has the sdk the release asks for (`minSdk`). Both halves end by
  themselves, when the next Mabel comes out. Which Mabel is the first to update its plugins is
  one line (`UPDATES_PLUGINS_SINCE`, none yet, #1434), and a test that asks the app itself fails on the day it
  does and the line isn't set. The same rule holds the PC games named as read on Windows, and the versions on the Ship of Harkinian
  page. _(the maintainer, 2027-01-01)_
- **SITE-68** (#1673) A plugin the app keeps at the Mabel's pin on Windows (PLUGINS-102: one with a game on the core's list
  of Windows programs, the file the app reads) never updates by itself there, so what a newer release adds to its Windows builds (a version, a feature) needs the next
  Mabel whatever Mabel is on offer, and its other builds follow SITE-53. A release that only mends something gets no line:
  its own notes say it. Where Windows alone waits, a game's page says "On Windows, some of this needs the next Mabel.",
  never the line for every system, since on Linux the plugin updates by itself. The site reads the plugin ids from that same
  file in the checkout, not from the released tag (unlike SITE-61 and SITE-62), and a test holds them to the app's own
  `heldWithMabel`. The system of a build is read from the end of its label as the records write it; a label that
  ends in a game's own version ("Steam, Windows 1.5.12620") names the game's Windows program, which Mabel reads on
  Linux through Proton, so it is not a Windows build (a held plugin's Windows build is told by its id on that list
  if it ever needs to be).
- **SITE-54** The site follows the plugins by itself. It states what it was made from in `made-from.json`: the version of
  Mabel and of each plugin, which plugin each game is, and each newest release it refused, with when (SITE-52). A refused one is left
  alone until the plugin has a newer one or a day has passed; a time that hasn't come yet counts as long ago. `.github/workflows/site-follow.yml` compares that with each plugin's newest
  release, and only where they differ starts the site's own workflow, on `main`; each of that workflow's jobs has a time limit. It starts none while one of `main`'s runs waits or is going (a fork's pull request from a branch called `main` is none), so it
  takes no deploy's place, and the next look sees whether the site caught up. It uses the run's own token: reading, but for one job that may start a workflow and runs none
  of our code. `yarn release-plugins` starts this look once a release is out (RELPLUG-12), and that is what the site relies on. Its timer is only
  the net under it: it is set for every hour, but GitHub starts this repository's daily timed jobs 7 to 9 hours late, and had
  not started this one once in its first three and a half hours. _(the maintainer, 2027-01-01; how often it comes: #1469)_
- **SITE-55** When that look fails, or the site is behind and its last build on `main` failed, one issue says so and
  names the run. It names each plugin whose newest release was refused too, until that plugin's fits. The next look tries again and updates it, and it closes once the site has caught up. _(the maintainer,
  2027-01-01)_
- **SITE-56** What a plugin's release holds is data. It is read by the sdk's schemas and escaped on every page as the site's own
  words are, nothing in it is run, and in a run's log it is one short line.
  An answer over 4 MB, or a release with more than 200 files that may be records, is refused before it is read through. A record's `links`
  are shown only where the address is in the core's own table or in what the newest Mabel brings, and in the words that has
  for it. _(the maintainer, 2027-01-01; the limits and the links: the lead, 2027-01-01)_
- **SITE-57** The site's address is `https://playwithmabel.com/`, and one line says so (`SITE_URL` in `tools/site/shell.mjs`).
  The app's link to the games list is that address too. Plugins, releases and the Linux install line stay on GitHub. No
  page, and nothing else here but what tells of it, names the address until 2027-01-01,
  `https://mabelguide.github.io/mabelguide/`. Mabel 2.6.0 still opens its `#games`, and GitHub sends it on.
  _(the maintainer, 2027-01-01)_
  After a change of address, look at the front page itself: on 2027-01-01 it went on answering a 404 kept from before
  the switch while every other page was there. GitHub kept it for an hour, then the page came back by itself.
- **SITE-58** The site is the same at the root of a domain and below a folder: each link, picture, script, font and the
  demo is named from the page it is on, never from the domain's root, and every page named is there.
- **SITE-59** Four short addresses go on by themselves, with scripts off too and with nothing counted: `/install` to the
  front page with "Get Mabel" open (with scripts off, to its button), `/games` to the list of games, `/help` to the three
  steps that set Mabel up, and `/discord` to the Discord invite. Each is a file of the site with the same link to press.
  _(the lead, 2027-01-01)_
- **SITE-60** The games listed at a release's tag are read only when they are in the format the site's code reads: a release,
  plugins with an id and a version, each game with its id and its builds' ids. A game's `features` (`yes`, `partial`, `no`) may
  be missing, as in an older release's list: that game brings no features, its games are still listed and the build goes on, so
  the site keeps building from the newest release whatever an older list lacks. Features that are there but not in that shape, or
  a list that lacks what a page cannot do without (the release, a plugin's id and version, a game's `gameId`, a build's id), or is
  no object, is not read: `released.mjs` stops, nothing is published and the old site stays (as for a Mabel release that doesn't
  fit, SITE-52), with one line that names the release and what in the list doesn't fit, never a failure inside the code that
  reads it. _(#1344, from #1338's review; the lead, 2027-01-02)_
- **SITE-61** Whether a game is read "through Proton" (SITE-48) is the release's own: the core's list of Windows programs is read from
  the release's tag, as its games are, and carried in the support data (`windowsBuilds`), so a pin made on `main` after the release
  changes nothing of it. Support data with no such field (`support.json`, for a pull request's or a local build) uses the checkout's
  own list. _(#1344)_
- **SITE-62** The same list decides the Windows mark of a game and the PC games the site says Windows reads (SITE-11): a build
  counts when it was run and checked there and is on the release's own list (`windowsBuilds`), not main's; support data with no
  such field uses the checkout's list. A plugin's programs, for the Proton mark, still come from its own release, else the
  checkout's pinned manifests. _(#1344)_
- **SITE-63** The programs a game is built from, which say what system it runs on (SITE-48), are the release's own: the plugins' list
  the core ships (`known-plugins.json`) is read from the release's tag, as its games are, and the builds in it (each with its id and
  name, and its kind when it has one) are carried in the support data (`manifestBuilds`), so a plugin pinned on `main` after the
  release changes nothing of it. A program the plugin's own release brought (SITE-52) comes first; these are looked at only for a
  build it doesn't name. Support data with no such field (`support.json`, for a pull request's or a local build) uses the checkout's
  own list. A list at the tag that is not a list of plugins whose games' builds each have an id and a name is not read:
  `released.mjs` stops, nothing is published, with one line that names the release (SITE-60). A tag with no such file (an older
  release) doesn't stop the build, as in SITE-60: it brings no builds, and the site keeps building from the newest release. Both
  v2.5.0 and v2.6.0 hold the file. _(#1344)_

SITE-58 and 59 are checked in Chromium and WebKit by `node tools/ui-check-site-short.mjs`.
SITE-41 to 46 and 48 to 51 are checked in Chromium and WebKit, at 360, 390 and 430 px, by `node tools/ui-check-site-phone.mjs`,
SITE-50 and 51 at 820 and 1440 px too; the
demo page's check runs it at 390 px, with the Back of SITE-45 held 300 ms and each next page 600 at 390 and 820 px, so
that a check which moves on before the Back lands fails every time.
