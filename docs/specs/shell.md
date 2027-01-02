# Shell: the page, the bar, what every screen shows

- **SHELL-01** Every page the game offers is always shown. There are no switches to hide a page,
  and an old `#panels=` link is stripped from the address and ignored. _(the maintainer, 2026-12-09)_
- **SHELL-02** The bar holds the game's logo on the left, the page tabs in the centre and the
  Settings cog on the right, on every screen. _(the maintainer, 2026-12-09)_
- **SHELL-03** A tab is its icon alone, on every screen; the current one sits in its gold plate.
  The page's name is in its title strip (SHELL-08), not the bar. _(the maintainer, 2026-12-10;
  replaces 2026-12-09's "the current tab adds its name, a tablet names every tab")_
- **SHELL-04** At 360 px wide the logo, the tabs and the cog all show, and no tab runs under
  the cog. _(2026-12-10; replaces 2026-12-09's "the logo goes first", which tab names needed)_
- **SHELL-74** In a game with no logo to show, the logo's empty place gives its room to the tabs, so the
  five pages' icons all stand whole in the bar at 360 px and at 390 px, with no guide open. A
  game with a logo is as in SHELL-80. _(2026-12-30)_
- **SHELL-75** At 320 px wide too, in a game with no logo, the five pages' icons all stand whole in the
  bar with no guide open: below 340 px the bar's padding and gaps shrink, and no touch box does (a tab,
  the cog and the + stay 44 px). A game with a logo is as in SHELL-80. _(2026-12-31, #1177)_
- **SHELL-80** On a screen under 402 px wide the game's logo is not drawn, so a game with a logo and five
  pages shows all five icons whole in the bar, none under the cog, at 320, 360, 375, 390 and 400 px
  with no guide open. At 402 px and wider the logo shows as before and the five icons are whole too,
  so nothing moves there. The logo's name stays for a screen reader. _(the maintainer, 2026-12-31:
  "hide the logo on the narrowest phones so all five tabs fit"; 402 is where the row first holds five
  tabs beside a logo, measured on 2026-12-30, #1177)_
- **SHELL-05** A tab shows the game's icon where the theme names one, and the app's own icon
  where it doesn't or the art isn't built. _(the maintainer, 2026-12-09)_
- **SHELL-06** Settings is a plain cog with no name beside it. _(the maintainer, 2026-12-09)_
- **SHELL-07** The bar never shows the place name. _(the maintainer, 2026-12-09)_
- **SHELL-08** Every page but the Map opens with a title strip: the page's name, and at its right
  end the page's options button where the page has options. The Map has no title (it's obvious)
  and keeps its options in its own toolbar. Options are never in the bar. The strip is the first
  thing in the page's scrolling column, scrolls away with its cards, and has no background of its
  own (the maintainer, 2026-12-10: "part of that column of cards that scrolls", not pinned).
  _(the maintainer, 2026-12-10; replaces 2026-12-09's "the options button sits in that page")_
- **SHELL-82** The signs in the header stand level: the middle of what is drawn in the "+" and in the
  cog is within 1 px of its own button's middle, and the "+" within 1 px of every tab's icon, on a phone
  and an iPad, with the app's icons, a pack's own pictures and a guide's tab, while no job runs (the cog moves up
  then, to make room for its bar). The × that closes a strip under the header is in its button's middle too. Each is drawn as an icon, never typed, for a typed sign stands
  where its font puts it: the "+" was 4 px low. _(#1614, 2027-01-02)_
- **SHELL-09** Pages don't change on a swipe; only the tabs change them (a swipe would fight
  the map). _(the maintainer, 2026-12-09)_
- **SHELL-10** Only a page's own content scrolls; the document itself never scrolls.
  _(the maintainer, 2026-12-09)_
- **SHELL-11** The offer to switch to the PC's `.local` name goes away once dismissed (×) or acted on
  (Check), and isn't made again on that screen. Until then it may cover the tabs: decided, the
  maintainer, 2026-12-08 (`docs/ui-polish-notes.md`).
- **SHELL-21** The offer to switch to the `.local` name sits at the top, until it is dismissed or
  acted on (SHELL-11), its × on screen and tappable at 360 to 390 px wide. It is drawn in the
  theme's own colours, its Check and × at least 44 px. It is made on the unpaired page (PAIRING-100),
  where there is no bar and it sits at the top of the page, and never inside the app: a move after
  pairing loses the pairing, for the cookie belongs to the address it was given on (the lead's
  decision, #978, 2026-12-28). _(the maintainer, 2026-12-08,
  confirmed 2026-12-19: "i was happy it hid every tab/row"; the theme's colours and 44 px buttons
  found live on a Pixel, 2026-12-19, where it was cream on the dark theme)_
- **SHELL-22** The offer never shows on top of a pop-up (the first-visit spoiler question, adding a
  guide). It was made inside the app and waited for them to close; it is no longer made there, for
  a move after pairing loses the pairing (the lead's decision, #978, 2026-12-28), and the unpaired
  page it is made on has none. _(found live on a Pixel,
  2026-12-19: it showed over the spoiler question)_
- **SHELL-70** A device that is paired at the address it is on is never offered the move to the
  `.local` name: the app asks for the PC's names and for the name, and draws the offer, for no
  paired device, at an IP address or any other. Proved by: a web test of the app opened at an IP
  address by a paired device, which finds no offer and no request for `/api/hostnames`.
- **SHELL-15** A page's options button is drawn the same height as the tool buttons beside it
  (the Map's Note and Nudge), its touch area still 44 px. _(the maintainer, 2026-12-10)_
- **SHELL-14** Nothing is pinned under the bar: a page's content, its options and Chat's hint style
  sit in the page's scrolling column, under its title. A pack's status strip (Majora's Mask's
  clock) shows on Items alone, under its title, and on no other page, Settings and the Map
  included (MAP-09). The one
  exception is a warning that must show on every page (no connection, no game, a game or pack
  that can't be read). The one-time `.local` offer is not pinned: it sits over the bar until
  dismissed (SHELL-21). _(the maintainer, 2026-12-10: "I dont want stuff pinned underneath the
  header bar")_
- **SHELL-16** The tab you're on sits on a quiet plate: easy to find, never brighter than an icon
  in the theme's trim colour beside it. _(the maintainer, 2026-12-11: "just go easy on the
  highlight"; Donkey Kong 64's golden banana sat beside a strong gold plate)_
- **SHELL-17** In a theme whose sections are pages (a game's menu colours), the plate behind the
  tab you're on is tinted from the page's card colour, so the bar and the cards below agree; the
  page's heading keeps its own colour, so the plate no longer matches it. _(the maintainer,
  2026-12-12, design call (v): "plate from the card colour", the mismatch with the heading
  accepted; Mario Golf's gold plate sat over light blue cards)_
- **SHELL-13** Tab icons are 28 px and in full colour whether or not their page is shown: with no
  names in the bar, the icons alone say which page is which. _(the maintainer, 2026-12-10)_
- **SHELL-12** With no game running, the app says so and how to start one; it never presents
  a game as being played when it isn't. _(the maintainer, 2026-12-06; the screen it sits on is
  SHELL-23, which replaces 2026-12-06's keeping the last game's state readable)_
- **SHELL-23** With no game live the app uses the default (stock) theme, never the last game's
  skin, logo, tab icons or tab names, and the body shows only the current message (SHELL-25)
  and the next steps (SHELL-57):
  none of the last game's pages, state or pack problems. The core keeps no game's state across
  visits (only its id, for "Last played"). _(the maintainer, 2026-12-19, #74: "the app uses the
  default (stock) theme, not the last game's skin", "the body shows only the current message";
  replaces 2026-12-06's design (overnight items 55-56), which kept the last game's state readable
  on purpose: "planning between missions isn't a requirement")_
- **SHELL-24** With no game live every tab except Settings is disabled, the guide tabs and the +
  and Chat's included: visible, named to a screen reader, `aria-disabled`, out of the tab order and
  doing nothing when tapped, and still readable on the stock theme (at least 3:1 against the bar).
  The five pages show, whatever the last game offered. _(the maintainer, 2026-12-19, #74: "every
  tab except Settings is disabled, guide and chat tabs included")_
- **SHELL-25** With no game live the bar above the page has no "No game streaming" line and no
  "How to set up Mabel" link: the page's body says it all (SHELL-57). The bar keeps what is not about
  starting a game: the plugins' own lines (PLUGINS-94, 95). It has no "Last played" line: the gold
  strip that said it is gone from this page (the lead's review of #1317: the maintainer's approved
  picture has none; SHELL-25 recorded keeping it, and #1317 doesn't say that). When the PC can't be
  reached (the link is down, or still connecting after a status
  was known) it says "Can't reach Mabel on your PC. Trying again…", since the page can't tell
  whether a game runs; a page that can't read the PC leaves the saying to
  its own banner (SHELL-20). A page still waiting for its first answer says nothing and shows the
  same stock, disabled screen. A game running that Mabel can't read keeps its own banner.
  _(the maintainer, 2026-12-19, #74; the unreachable case decided in #74's build; the no-game line
  and its link replaced by SHELL-57's page, the maintainer, 2026-12-31, #1317)_
- **SHELL-26** "Not live" is the stream status the status line already uses: connected and no
  game running, or the link down. A streaming game is held through a reconnect: the link may be
  down for 5 seconds, across the attempts' "connecting", before the screen counts the game as
  gone, so a blip never flashes the no-game screen (overnight 2026-12-05 item 96); a daemon that
  answers "no game" is believed at once. The same hold applies to what the stop would change
  elsewhere: a deploy restart while a game sits on its title doesn't swap the shell to the "Last
  played" game's theme until the hold ends (SHELL-28), and with no game live the no-game line stays
  for those 5 seconds of a dropped link before it says the PC can't be reached, so the line is
  not re-announced to a screen reader on every blip. A checklist sheet belongs to a live game: it
  never draws over Settings with none. The hold restarts each time the link drops: a link that
  drops and comes back every few seconds never says the PC can't be reached (decided in #106's
  review: "can't reach" would flip as often). _(the maintainer, 2026-12-19, #74: "a reconnect
  blip must not flash this screen"; #100's review)_
- **SHELL-27** When a game starts its theme, tabs and page return, and when it stops the app
  returns to the no-game screen, each without a reload. Settings, Build maps included, works as
  usual in between, and stays open until a game starts, as no tab can leave it. _(the
  maintainer, 2026-12-19, #74)_
- **SHELL-18** A shortcut to Mabel on an iPhone's or iPad's home screen shows the app's own
  icon: a 180 px PNG (`apple-touch-icon.png`, opaque, as iOS fills transparent corners black)
  drawn from `icon.svg` by `tools/make-app-icons.mjs`, never by hand; the SVG stays the favicon.
  The manifest names 192 and 512 px PNGs drawn the same way, one a phone may cut to its own shape, and the SVG. _(the maintainer, 2026-12-18: iOS ignores an SVG there, so the
  shortcut showed a generated placeholder)_
- **SHELL-19** A live message from the PC that this page can't take (not JSON, or failing its
  schema) is never dropped silently: it is logged through `debug` (`mabel:live`) with its type
  and the first schema issue's path, never its payload, and counted. _(#30, 2026-12-18)_
- **SHELL-20** When a rejected live message is one that doesn't heal itself (any known type but
  `state:patch` and `heartbeat`: the daemon sends those once, so the page would stay wrong), or the
  third rejected message of the page's life arrives (non-JSON, unknown types and patches count
  towards that), the page says "This page doesn't understand the PC's Mabel (updated?).
  Reload the page." until it is reloaded, and the link no longer shows as connected. This message
  itself never reloads the page (no bar and no button to press: the page only becomes the new one
  as SHELL-62 to SHELL-68 say), and one stray patch, heartbeat, non-JSON or unknown message alone
  shows nothing. _(#30, 2026-12-18; the reload clause replaced 2026-12-27, #825)_
- **SHELL-62** A page that comes back from the background (it becomes visible again) asks the PC
  which web app it serves now, and reloads itself once if that isn't the one it runs. There is
  no bar and nothing to press. This replaces the 2026-12-12 decision that a page never reloads
  by itself. _(the maintainer, 2026-12-27, #825: "why can we not detect a new version on window
  being active again (from background) and reload the page if there is a new version?")_
- **SHELL-63** A page that stays in front (left open beside the TV) does the same when its link
  to the PC comes back after it dropped, which is what an install of Mabel on the PC does
  (it restarts). The first connection of a page asks nothing. _(#825)_
- **SHELL-64** The reloaded page opens where it was: on the same tab, on Settings if it was
  open, and on the same place and floor of the Map when the Map was showing a place the player
  isn't in (Show on map). _(#825)_
- **SHELL-65** The page never takes away something half done: while text is typed and not sent
  or saved (the chat's box, a field being edited, a map note still open) or a chat answer is arriving, it waits, and
  reloads when that is finished. _(#825)_
- **SHELL-66** It can't loop: a tab reloads at most once to get from the web app it runs to the
  one the PC serves (it remembers that move), so a different one, or the PC going back to an
  earlier one, reloads again. When the PC
  can't be asked, or its answer isn't one, nothing happens. _(#825)_
- **SHELL-67** What is compared is the web app itself, not Mabel's version number, since a
  deploy to the PC changes the app and not the number: the PC answers `GET /api/app-build` with
  the built page's own file names (`{ build }`, the `/assets/` files of its `index.html`, sorted),
  and the page reads its own from the document it loaded. Nothing of the player is in the
  answer. A page with no built files of its own (the dev server) never reloads. _(#825)_
- **SHELL-68** The demo page, and a page that already runs the app the PC serves, never reload
  themselves.
  _(#825)_
- **SHELL-28** A game's state is the player's progress only once its run has reached play. A run
  goes from the first state the PC reads of the game (it started, or Mabel attached to it) to
  the game stopping. It reaches play at its first state in a stage (phase `in_stage`); after that,
  a loading screen between stages, the pause menu or a scene (`loading`, `menu`, `paused`,
  `cutscene`) is still the player's. Before it (boot screens, a logo or intro movie, the title and
  its attract demos, the file select, the load into the first stage) and on the title at any time
  (phase `title`), screens show the state live while it streams (the Map follows a demo's player,
  the status strip shows the pack's text), but the PC keeps none of it as the last session, and
  "Last played" (Settings' line for it, SHELL-28) names the game last played, from the PC and from the device's own
  memory, never one only seen before play; a game stopped before play leaves the one before
  named. The title ends play: the file select and the load that follow it are before play again,
  until the next stage. When play goes back to the title, the state played last is the one the PC
  keeps, and a file an older Mabel kept from a title is not a last session. A cutscene before
  any stage is not play: Paper Mario's attract demo and SotN's and Sonic Adventure's intro movies
  read as `cutscene` with no save loaded, and a new game's opening scene is kept a moment later,
  when its first stage starts. The PC counts each run from its start and tells a page that opens
  or reconnects whether the state it sends is the player's. A last session kept by a Mabel
  before this rule (2026-12-20) is trusted once, as a state alone can't say whether its run had
  reached play. A reset inside the emulator is no stop: boot screens read as `loading` or `cutscene`
  after it are kept as play, so a plugin reports a boot or intro that can follow play as `title`. _(#86, 2026-12-19: mabelguide-idtech1's attract-demo work reports Doom's
  demos as `title` at the demo's map, and the core kept a demo's level as the last session played.
  #111, 2026-12-20: on the gaming PC SotN's boot, `loading` in `menus`, was kept as the last
  session)_
- **SHELL-29** Nothing that happens before play (SHELL-28) is told as the player's: it sends no
  "entered" event for its place, and no item gained or objective finished, so neither the
  events a screen keeps nor the chat's recent events hold a demo's or a boot screen's. Reaching
  play enters the place it starts in, the one the title or the boot showed included (a new game on
  the demo's level); a title that lasts one sample in play doesn't. _(#86, 2026-12-19; #111,
  2026-12-20)_
- **SHELL-30** Each panel draws what it already has and says what it's still waiting for, in
  its own place: with a game live and its pack not yet answered, Inventory shows the live values
  (health, counters, gear) at once with "Loading this game's item grids…" where its grids go,
  Missions says "Loading this game's missions…" (never "No objectives here yet" before the pack
  has said so), and Ref says "Loading this game's reference…" rather than stand blank. A re-sync
  of the same game keeps the pack it has and says nothing; a game no plugin covers has nothing to
  wait for. A picture not built yet shows the slot's label (ITEMS-31), and the Map its own build
  (MAP-45). The pack is one fetch with no size to count, so it gets a sentence, not a bar. _(#94,
  2026-12-20, the maintainer: "maybe it loads in, but the map page is 'building...' maybe tapping
  to the inventory page shows the correct status, but no icons yet")_
- **SHELL-31** The no-game line's live region (`role="status"`) is on the screen, empty, whenever
  no game streams, before any line is in it, so a screen reader announces the first line
  (iOS VoiceOver may miss a region created together with its text); an empty one takes no room.
  In Settings the card at the top says it, in a live region of its own (SETTINGS-896, 899).
  _(#100, review finding)_
- **SHELL-32** A game Mabel knows, running in a version no plugin has checked, is said in plain
  words that name it: "We found <game>, but this version isn't supported yet." The name is the
  core's own: the title in the listing of the plugin the core pins for that game (never a word a
  plugin's code gave while running), and a game the core has no listing for is called "a game
  Mabel knows". _(#317, 2026-12-23; Ship of Harkinian's 9.3.3 against the plugin's 9.1.2)_
- **SHELL-33** That sentence is the page's body, in place of the empty Map (or whatever page was
  last open), on every tab the bar offers; where Settings is in front instead, it is the line under
  the bar, and it is never said in both places at once. It goes the moment a game streams or stops.
  For a disc the player named, it waits until an emulator runs; with none, only the developer's
  line is said. _(#317)_
- **SHELL-34** Under the sentence: "Works with: <versions>", the version labels the pinned
  plugin's listing gives its builds, each a short plain token (the listing is refused otherwise),
  and no line at all when the listing gives none; the core never fills one in. A plugin that labels
  a build declares `minSdk` 0.31.0 or later, the sdk that first reads the label: a core without it
  refuses the whole manifest. _(#317)_
- **SHELL-35** What to do next: "Check Settings → Plugins for a newer plugin that supports it.",
  with an "Open Settings" button, and a separate "See the support page" link. The support page is a
  link to the issues of the plugin's own repository, from the core's pinned list of plugins; a
  plugin the core doesn't list has no link. _(#317)_
- **SHELL-36** The build id is not in the sentence: it sits under "For a problem report", as
  selectable text, so it can be pasted into one. _(#317)_
- **SHELL-37** Every way a game is read gives the same screen, once the game's header is one the
  core's pinned plugin lists in another revision: a native program, a Windows game under Proton, a
  game on a disc in an emulator, and a game started through a launch wrapper. Left out, and still
  said only in the developer's line: an N64 ROM (the platform names no other revision of a game),
  and an image whose header a plugin lists but whose sha1 isn't the pinned one. _(#317)_
- **SHELL-38** Nothing leaves the PC because of it: showing the screen sends nothing, and its one
  link is the support page's address alone, with no query, no build id, no game or player data,
  opened in a new tab without the page as referrer. _(#317; `security-design.md`: the receiver may be the
  plugin's author)_
- **SHELL-39** A plugin's runtime words never reach this screen: the sentence, the versions and the
  link come from the core's own pinned listing, and the build id is shown only as the plain token
  the core read from the program (anything else is dropped). The developer's line, shown in the old
  banner where this screen isn't, is unchanged and may still carry a plugin's own `reason`.
  _(#317; `security-design.md`)_
- **SHELL-72** Where the plugin's listing names a supported program for the other system than the
  one found and none for the system found (a Windows game under Proton, the plugin reading only
  Linux; or the reverse), the screen
  adds one line under the sentence saying which version to choose in Steam. For a Windows version
  found: "Where it works: choose the Linux version. In Steam, Properties, Compatibility, uncheck
  "Force the use of a specific Steam Play compatibility tool"." For a Linux version found:
  "Where it works: choose the Windows version. In Steam, Properties, Compatibility, tick "Force
  the use of a specific Steam Play compatibility tool" and pick one." The system of a program is
  the core's own reading of its file name (`.exe` is Windows, any other name a Linux program), in
  the listing's builds and in the program found; the line is fixed words and one of two system
  names, never a word of the plugin's. No line where the listing names no program for the other
  system, where it names a program for the system found too (the plugin or the game is out of
  date, which is not a wrong version: both Zelda plugins list both), where the system found isn't known (a disc, a launch wrapper's report without it), or
  where the listing has none. _(#1050 item 3, the maintainer, 2026-12-29)_
- **SHELL-73** A Windows game a plugin reads, started from Steam under Proton without Mabel's
  launch option, is named: "Launch <title> through Mabel to read it: ...", or the blocked
  game's "Not read" sentence, where it used to be said that no game was running. Under the installed
  service the system refuses such a process's program and mappings (SETTINGS-530), so it is found by
  the Windows path Wine writes at the start of its command line: `Z:\` is the whole disk and `S:\`
  the Steam library the game is in, or its `steamapps` (Proton's own drives; a path on any other
  drive, `C:` included, names nothing). **The path alone names nothing:** the file there has to be a
  build the plugin pins, with the Unity game code it pins (MONO-01), as a readable process's has to,
  and an emulator, Wine's own programs and the never-read list (SETTINGS-104) are judged first, so a
  plugin's word for a file name never makes a notice. It is a notice only: the process is never
  opened (SETTINGS-531) and nothing of its command line is shown (SETTINGS-533). A game in a version
  no plugin pins still says nothing there. A FIFO named like a game holds nothing up. Held by:
  `packages/daemon/src/attach/windows-command-line.test.ts`. _(the maintainer's report of Hollow
  Knight, 2026-12-29)_
- _SHELL-40 (not built: nothing reads a running game's version yet) The version found is named
  ("We found <game> 9.3.3") only when the PC could read it from the game, never guessed from its
  build id._
- **SHELL-41** The screen at a phone's width (360 px) shows the sentence, the versions, the link
  and the build id with nothing running off the side, the link and the build id's row at least 44 px
  tall to touch, in readable colours. _(#317; held by `tools/ui-check-unsupported-version.mjs`)_
- **SHELL-42** The UI checks' `openPanel` returns only once the tab it clicked is the current one
  (`aria-current="page"`), and throws "<name> tab didn't open" when that doesn't happen within its deadline, the message
  also naming the current tab (or none), the tabs shown and whether the pack had loaded
  (`Inventory tab didn't open (current tab: map; tabs shown: map, inventory; tab live: yes; pack loaded: yes)`),
  with the wait's error as its cause, so a check never measures the Map where Inventory should be. A
  click that doesn't take (a bar redrawn under it) is made again inside the same deadline, only
  once the tab is live again (DEMO-64), never after a fixed pause, and said on the console.
  _(#169; held by `tests/ui-check-nav.test.ts`)_
- **SHELL-43** A plugin's `reason` for an executable it can't read is cleaned by the core before
  anything holds it: white space made one space, control, bidirectional and zero-width characters
  removed, at most 300 characters. A reason with nothing left shows the core's own sentence. It
  stays the developer's line only: it is never a problem record's code, a report, a link or an AI
  prompt. _(#348; `security-design.md`)_
- **SHELL-53** When the game shown has maps built by older asset code than its installed plugin's
  (`mapsOlderBy`, MAP-17, MAP-101), a strip says "<the game's title> has an update. Rebuild its
  maps to see what's new.": the title as the pack declares it ("This game" without one), no
  version number and no other plugin text. The strip is in the page flow, in the shell's banners
  above the page, on every tab where the build's own progress shows (MAP-53): it pushes the page
  down and is never fixed or floating, so at 360px it covers no control on any tab. Its
  **Rebuild** opens the game's own page in Settings (`#settings/games/<id>`, SETTINGS-374), where its Build is, and
  builds nothing itself (MAP-80); its **×** dismisses it. Both are at least 44px square and
  reached by the keyboard, and the strip is a polite status notice. A page that may not change
  plugins (PAIRING-17) is shown it without Rebuild, saying the primary device can do it. It shows
  only while the stream is up, as the build's progress does (MAP-53). Nothing when the maps are
  current, none were ever built, or the plugin has no code to rebuild them with (the same fact
  as MAP-101, not a second one). _(#535, the maintainer, 2026-12-25: "a dismissable
  toast/notification, telling the user that they need to rebuild the maps"; as a strip in the
  page flow, 2026-12-25: "covering buttons isn't acceptable, on any page")_
- **SHELL-54** The strip goes while a build of the game is under way (the cog's bar and Settings' row
  take its place, MAP-53) and once the maps are current; it never starts a build.
- **SHELL-55** A dismissed strip stays dismissed for that game and that installed plugin version,
  on this device, a reload included (`mabel.rebuildDismissed.<game>`); another game's is
  unaffected, and a plugin update that needs a rebuild shows it again. The quiet line (MAP-101)
  stays after a dismissal.
- **SHELL-56** The rebuild strip (SHELL-53) is not shown while Settings is open: its **Rebuild**
  only takes the player there, where the game's card already has the build button. Closing
  Settings shows it again while the maps are still older and it was not dismissed; opening
  Settings is not a dismissal (SHELL-55 holds), and on every other page it shows as SHELL-53
  says. _(the maintainer, 2026-12-25)_
- **SHELL-58** The Windows steps of "How do I set up Mabel with my game?" (SHELL-76) say "Nothing
  to set up": "Start the game as you always do, from Steam or anywhere else. The first time, Mabel
  asks to read it: press Allow." That is true only where the PC says it is Windows and its core
  list holds a Windows game (`/api/network`: `pcOs` and `windowsGames`, read by one hook). Where
  the PC is Windows and `windowsGames` is false the Windows steps say only what works there
  (FIRSTRUN-31), never "Nothing to set up". On a PC that is not Windows the list says nothing of
  Windows, so the Windows steps, asked for there, say "Nothing to set up" (a test holds it). _(#741 item 1; the lead's review; the words the maintainer's, 2026-12-31, #1317)_
- **SHELL-59** The page asks the PC what it is each time the link goes live, not once, so a page that
  opened before the PC came up is not left on the old words. Its steps start on the system the PC
  says it runs (`pcOs`): Windows steps on a Windows PC, Linux steps on any other, and on a PC that
  has not answered, which is never taken for Windows; a choice the player made (SHELL-76) is kept
  when the PC's answer comes. _(the lead's review of #741; the maintainer, 2026-12-31, #1317)_
- **SHELL-60** While a game is running that the first-time question or its waiting line is about
  (SETTINGS-175), the no-game line and the steps are not drawn: they would say there is no game.
  _(the lead's review of #741)_
- **SHELL-61** Only the first-time question and the waiting line hold the no-game words back
  (SHELL-60): a plugin update's question can wait with no game running, and the page's body is
  not left empty until it is answered. _(the lead's review of #748, #764)_
- **SHELL-69** A text button a question holds back for its quiet time (SETTINGS-176, FIRSTRUN-10:
  "Not now", "Never", and the like) looks off while it is: dimmed and with no pointer, as the
  filled buttons beside it are, so a tap in that moment reads as waited on and not as ignored.
  _(the lead's review of #748, #764)_
- **SHELL-71** The Linux steps of "How do I set up Mabel with my game?" (SHELL-76) are "From
  Steam": "Paste this into the game's launch options.", the line `~/.local/bin/mabel run --
  %command%` with a Copy button, and then "Using an emulator? Start the game itself, not the
  emulator's menu." The line is the one the daemon's own notice gives (`STEAM_LAUNCH_OPTION`) and
  `docs/install-linux-manual.md` step 5. The clipboard is written only on the tap, and nothing is
  sent. The line is drawn only in the Linux steps, marked `data-launch-line`, so a Windows
  PC's page, and the page of a PC that has not said yet while it shows the Windows steps, hold none.
  (the lead's order, #988, 2026-12-29; the words the maintainer's, 2026-12-31, #1317) Proved by: a
  web test that opens the steps for a PC that says `other` and finds the line and Copy writing it
  to the clipboard on a tap, one with `windows` that finds none until Linux steps are asked for;
  and a test that the line is the daemon's. A line for a game started from Heroic, Lutris
  or a shortcut is not part of this until the lead has tried it; one for a terminal is SHELL-84.
- **SHELL-83** Where the PC says it isn't Windows, the line under "Ready when you are" is "On Linux, start your game
  through Mabel and it'll appear here.", never "Start a
  game and it'll appear here." alone: there Mabel reads only a game its launch wrapper started, whatever
  `ptrace_scope` is. A Windows PC's page, and one whose PC hasn't answered, keep the old line. The page goes by
  `pcOs` of `/api/network`, which it reads already (SHELL-59): nothing new leaves the PC. _(#1618)_
- **SHELL-84** After "From Steam" the Linux steps have "Outside Steam": "Paste this into a terminal, then type the
  game's own command after it and press Enter.", the line `~/.local/bin/mabel run --` and a Copy button,
  which writes it with the space the command follows. It is marked `data-launch-line` as Steam's is, so the
  Linux steps hold two and the Windows steps none. _(#1618: a newcomer's walk started their game with it)_
- **SHELL-85** A game started without Mabel (the PC's notice "Launch <title> through Mabel to read it", SHELL-73,
  SETTINGS-532, 910) is said in the strip under the bar as "<title> is running, but Mabel can't read it. Close it, then
  start it through Mabel." and a button, **Show me how**; no command stands there, where it can't be copied. Under it is the whole
  no-game page (SHELL-57), not an empty one, and the button opens "How do I set up Mabel with my game?" on it, in
  view and with the focus. Each press shows the PC's own side of the switch (SHELL-76), whichever was read before. With Settings or a guide in front it opens the same steps in Settings → Help (SETTINGS-901). A
  game in an emulator whose console has a launcher of its own (`Platform.launcherHint`) has it first in the Linux steps, under "In an
  emulator": "For ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel. Start the game itself, not the emulator's menu."
  The page takes the title and the launcher out of the notice, so nothing new leaves the PC. _(#1618, the lead, 2027-01-02)_
- **SHELL-57** With no game live (and no known game in an unchecked version to say, SHELL-32), the
  page's body is the round piece of map from Mabel's icon with the cursor on it, "Ready when you
  are", "Start a game and it'll appear here." (on Linux SHELL-83's line; the word PC left out on purpose: a Steam Deck's
  owner doesn't call it one), and three questions, each a button that opens in place under itself
  (`aria-expanded`): "Is my game supported?", "How do I set up Mabel with my game?" and "Still
  stuck?". All are closed at first, and opening one closes the one that was open. Nothing else is in
  the body but the Connect card on the PC's own page (FIRSTRUN-01), which the checks count apart
  (marked `data-connect-card`) and allow once; a live game and Settings have none of it. Only what
  opens the browser is underlined text (SHELL-77); anything that changes the page is a button (so is
  the bar's "Settings → Plugins", PLUGINS-94). The question icons and the games link are in the
  page's accent text, the gold of the approved picture. A
  game running that is not read, or waits for an answer or is about to show, has none of this
  (FIRSTRUN-22, 27, SHELL-60), but one started without Mabel has it all (SHELL-85). _(#707; replaced by the maintainer's approved page, 2026-12-31, #1317)_
- **SHELL-76** "How do I set up Mabel with my game?" opens on a switch of two sides, **Windows** and **Linux**, always in
  that order, with the side lit (the accent's fill, 3:1 or more from the other) whose steps are on the page. It starts on the system
  the PC runs (SHELL-59). It is a pair of radio buttons named "Show the steps for", so a screen reader says which is chosen; a tap anywhere on
  a side, Left and Right, or Enter on a side changes it; Up and Down never do, for the sides stand side by side: they go on to the page. A controller's arrows move to a side and A chooses it
  (STEAMENTRY-03), and the focus ring shows on the lit side too. Each side is 44 px high or more and its word 4.5:1 or more.
  The no-game page and Settings → Help (SETTINGS-901) draw the same one. _(the maintainer, 2027-01-02, #1598: "yes, change it to the
  Windows | Linux switch". It replaces the decision of 2026-12-31, #1317: two buttons, "Show Windows Steps" and "Show Linux
  Steps", the shown one greyed. A new player took the bright one for the steps they were reading and followed the
  wrong ones.)_
- **SHELL-77** "Is my game supported?" opens to "New games are always being added. For the full list,
  please check the online games list:" and one link, `playwithmabel.com/#games`, which
  opens the site's list in a new tab on a tap (`rel="noopener noreferrer"`), with nothing about
  the player or their game in the address. No search and no list of games is on this page: the
  list is kept in one place. _(the maintainer, 2026-12-31, #1317)_
- **SHELL-78** "Still stuck?" opens to "Tell us which game it is and how you start it." and two
  buttons: **Ask on Discord**, which opens the Discord invite in a new tab on a tap
  (`rel="noopener noreferrer"`, nothing about the player in the address), and **Report a problem**,
  which opens the sheet Settings has (REPORTS-01 to 04), unchanged. _(the maintainer, 2026-12-31, #1317)_
- **SHELL-79** The two addresses the page opens, the games list and the Discord invite, are one
  constant each in the web app, and equal the site's own (`DISCORD_URL` and `SITE_URL` in
  `tools/site/shell.mjs`; the games list is the site's front page at its `games` section). _(#1317)_
- **SHELL-81** Everything pressed on the no-game page is a finger's size (44 px or more each way), the
  games link included, and lies over nothing else pressed; the words of a button are never parted by a
  gap in the middle ("Ask on Discord"); and the small Connect button is in the middle of the page,
  under the questions. _(#1355)_
