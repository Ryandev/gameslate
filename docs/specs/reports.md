# Problem reports: what the PC records, and what the tester sends

The first outside tester (#21: Windows, RetroArch, a phone as the second screen) sends the
maintainer a useful problem report from the page with one tap, and the report can't be used to
get anything else off their PC. This is the reports half of #37, with what it builds on: #27's
plugin failure records. Its design is the revised one after the security reviews (#27's comment
of 2026-12-13, #37's of 2026-12-16); the updater half of #37 waits for the maintainer's
signing-key decision.

**The rule (`.claude/rules/security-design.md`):** a plugin's text is hostile, and the receiver
may be the plugin's author (a core issue is public). A report holds only what the core made:
versions, ids, kinds from a closed list, positions in code. Never a message.

## What goes out

A report leaves the PC only when the tester taps **Open on GitHub (sends this text to GitHub)**
(the browser opens GitHub's new-issue page with the text in the link) or **Copy** (the
clipboard). Before either, the PC sends the page the records over the home network.

| Field | Controlled by | Goes to |
|---|---|---|
| The issue's title: "Problem report from Mabel <version>" | the core | GitHub, in the link the tester opens; the clipboard |
| The tester's note | the player | same |
| Mabel's version (the PC's and the page's; the sdk is the one built into that version) and the OS as `process.platform` and arch | the core | same |
| Each record's `fault` (plugin or core) and kind, from a closed list | the core, from where it caught the failure (a plugin can provoke a kind by really doing it: about 4 bits) | same |
| A plugin record's plugin id, version and contract (`sdkApi`) | the plugin's pinned manifest, fixed at install | same |
| A plugin record's game id | the plugin's description at load, checked against its manifest's games, before any game is read | same |
| A plugin record's build id | the core (the hash or serial it matched against the manifest) | same |
| A refused hook's name | the core (the names of its own host functions) | same |
| An invalid state's schema path | the core, from the schema's shape: a key the plugin chose is `*`, an index `[]` | same |
| A plugin frame: the line in the plugin's `live.js` | the plugin can choose it (it can throw any `stack`), within its bundle's line count and at most 65,535 (16 bits) | same |
| A daemon frame: source file and line | the core: a frame of its own bundle, read after the error's own header line (so a message can't forge one), named through the source map shipped with it when the record is written; one that doesn't resolve is dropped | same |
| A page error's script file, line and column | the browser's own record of the throw (an error event's file, line and column), or a rejected Error's stack after its header line; the page sends only the file name and the numbers | the PC (a POST on the home network), which keeps only a source file and line its current web build's map resolves them to, then GitHub |
| A core record's day and count ("once" or "several") | the core; a plugin can provoke some core records (a page error from state it emits), so their day and count carry a few bits too | GitHub, in the link; the clipboard |
| A "couldn't identify the game" record's console and reason | the core | same |
| The records, as listed in Settings | the core | the page, over the home network (`GET /api/problems`) |

**Never in a record, a report, the link or the clipboard:** error messages (a plugin's, the
core's or the page's), stack strings as a runtime gave them, log or stderr lines, function names
a runtime gave, paths, user names, host names, IP addresses, page URLs, game memory, hook
arguments or results, state values, RetroArch's replies, disc or file names, and for a plugin
record any time or count.

**Accepted residual** (also in `docs/plugin-architecture.md`, "Residual risks"): a plugin can
choose its kind (4 bits), whether a record names a game and which of its manifest's (a few bits),
its hook (3 bits), an invalid state's path among the schema's shapes (about 10 bits) and its top
line (16 bits): under 40 bits a record, times 3 records per plugin per core version
(REPORTS-13), plus the few bits of page errors its state can provoke. A plugin can also forge
the engine's own InternalError (QuickJS exposes it), which only labels it `over-memory` or
`stack-overflow` and switches it off, as really running out would. All of it is shown in full
before any of it leaves. The cap is per plugin id, not per version, because a plugin installed
by URL updates itself and could mint versions; the version in each record still tells which
release was installed when it failed, a few bits more for a plugin that updates itself often.

## Criteria

### The tester's report (`packages/web/src/panels/ProblemReport*.tsx`, `connection/problem-report.ts`)

- **REPORTS-01** Settings → Report a problem (SETTINGS-820) has a "Report a problem" button. It opens a sheet showing the
  report's exact text, read-only, and a box for the tester's own note; the text shown changes with
  the note. Nothing leaves the PC or the page until the tester taps a button on the sheet.
  _(the maintainer, 2026-12-16, #37)_
- **REPORTS-02** The sheet's **Open on GitHub (sends this text to GitHub)** opens Mabel's
  new-issue page on GitHub (`https://github.com/mabelguide/mabelguide/issues/new`, a constant in the
  core, never a plugin's link), with the core-made title and, as the issue's body, the text the
  sheet shows, byte for byte. The link is opened with no referrer (`rel="noreferrer noopener"`,
  besides the daemon's `Referrer-Policy: no-referrer`), so the page's address doesn't go to
  GitHub, and its query is built by `URLSearchParams`, so the tester's note can't add GitHub
  parameters. _(#37 review, finding 14; spec review 2026-12-17, finding 10)_
- **REPORTS-03** A report whose link would be over 8,000 characters isn't offered as a link: the
  sheet offers Copy only, says why, and the text is never cut short. _(#37 review, finding 14)_
- **REPORTS-04** **Copy** puts the shown text on the clipboard and nothing else, within the tap:
  the clipboard API where the browser offers it, else (a page on plain http, the usual case) the
  selected text through the browser's copy command; where both are refused the text is left
  selected for the tester to copy, and the sheet says so. The records are marked reported only
  once the text is on the clipboard (or the link opened), and the sheet's text stays as it
  opened while they are marked. _(review 2026-12-17, correctness 1;
  #27 revised design: "Copy anywhere copies the report text, byte-identical
  to the report sheet")_
- **REPORTS-27** Once Copy has put the report on the clipboard, the sheet says what to do with
  it, in plain words that name no service: "Copied. Paste it in a message to the person who asked
  you to test Mabel." Where the text is left selected instead, the sheet says the same next
  step after "copy it yourself". Copy comes first on the sheet, before Open on GitHub, which is
  unchanged. _(the maintainer, 2026-12-18, #37: the first tester may have no GitHub account and
  sends reports back by pasting them into a direct message. Context, not a rule: Discord turns a
  paste over 2,000 characters into a `message.txt` attachment, which is fine, so a long report
  isn't cut or split.)_
- **REPORTS-05** No daemon route returns, opens or sends an issue link, and the daemon never sends
  a report anywhere: the link is built in the page, from the tester's tap. _(#37 review,
  finding 15)_
- **REPORTS-06** Settings → Report a problem lists the problems the PC recorded, newest first, each with its
  kind in words, where it happened in short (the plugin and its game, or the console; the
  places in code are the report's), and whether it goes in the next report, was reported, or is
  left out ("left out: enough of these went in already", past the cap). Before the PC answers,
  or when it can't be reached, the list says so, never "None recorded". _(#27 UI plan,
  2026-12-13; review 2026-12-17, UI and fail-loud)_
- **REPORTS-21** A report lists its records in an order fixed by their content (source, plugin,
  kind, game, place), never by when they happened, and holds no record id: two PCs that recorded
  the same problems in different orders give byte-identical reports. _(spec review 2026-12-17,
  finding 5)_

### What a record holds (`packages/sdk/src/problems.ts`, `packages/daemon/src/problems/problem-log.ts`)

- **REPORTS-07** Records are made by the core at the point of failure, never read from a log or
  stderr, and their schema has no field for text: kinds and reasons are enums, ids match the id
  patterns, numbers are bounded integers. _(#37 review, findings 10, 12)_
- **REPORTS-08** A plugin record holds: the plugin's id, version and contract, the game id and
  build id where the failure was in a game's session, the kind, the hook or schema path where the
  kind has one, and the top frame's line in the plugin's `live.js` only when the stack's first
  line is a frame of that file with a line within its line count and at most 65,535 (QuickJS
  gives a line only for a named function's frame). It holds no time and no count,
  and neither does what the PC sends the page about it. _(#27 revised design; #37 review,
  finding 8)_
- **REPORTS-09** A plugin that throws an object whose message and stack hold a fake secret, a home
  path and 500 forged frames gives a record, and a report, with neither the secret nor the path,
  and at most one line number. _(#27 revised design, its first test)_
- **REPORTS-10** A plugin's kind is decided by the core from what the host saw, never from the
  error's text, in this order: a limit the call broke and the host enforces (`over-read-budget`;
  `over-time` for a WebAssembly call stopped by its watchdog or a call that ran past twice its
  budget, a poll past its budget alone (REPORTS-65), even one that returned or caught the error, unless it broke a limit named here first); `over-time` when the budget's interrupt
  fired; `stack-overflow` for the host's own stack running out (V8's `RangeError`);
  `over-memory` and `stack-overflow` for an error whose prototype is the engine's InternalError's
  with the engine's message (forgeable: see the residual); `refused-hook-call` when a hook threw
  during the call (with the hook's name, even if the plugin caught it and threw its own);
  otherwise `threw`. The host's checks of the output add `invalid-state` (with its schema path,
  or none for an inventory contradiction), `invalid-views`, `unparseable-output` and
  `oversized-output`. The guest is switched off by the kind, so `throw new Error("out of
  memory")` is `threw` and leaves the plugin on. A switch-off is recorded once, where it
  happened, whether the call threw or returned. _(#27 review, finding 5; spec review
  2026-12-17, correctness 2-4)_
- **REPORTS-11** A hook that throws while serving the plugin's call makes the failure the
  plugin's (`refused-hook-call`, the hook's name), whatever the hook's error said: a plugin
  passing a fake secret to a hook that throws gives a record with neither the secret nor
  `/home/`. Only a failure outside any plugin call is the core's. A hook failing on the core's
  own I/O (a memory map it can't parse) is counted as the plugin's too, and accepted: it takes one
  of the plugin's places, never more. _(#27 revised design, "Fault")_
- **REPORTS-12** An invalid state's schema path keeps only the keys the schema names: a record
  key the plugin chose is `*` and an array index `[]`, so a state whose `counters` holds a key
  named with a fake secret gives `counters.*`. The path is made by walking the schema beside the
  issue's path; where the walk can't follow (a union), every later key is `*`. _(#27 review,
  finding 3)_
- **REPORTS-13** Only the first 3 distinct records of a source can ever go into a report, decided
  by the PC when it writes them, not when the tester taps: a source is a plugin (by id, whatever
  its version), the page, the daemon or the game reader, under one core version; the same record
  written under a later core version is that version's, and takes a place under it. Later records of
  that source are past the cap from the start: listed in Settings, never in a report. A
  reportable record goes in every report until one is opened or copied; then it is marked
  reported and left out of later reports. Marking only changes what Settings shows, so a lost
  mark or two screens at once can't let more out. The choice is kept on the PC across restarts.
  10 distinct failures of one plugin, with two reports and the mark lost between them, put the
  same 3 records in both. _(#37 review, finding 13; spec review 2026-12-17, security 2-3,
  correctness 5)_
- **REPORTS-14** A core record (the daemon, the page, the game reader) carries the day it last
  happened and its count as "once" or "several"; a plugin record carries neither. _(#37 revised
  design, Reports)_
- **REPORTS-15** The record log on the PC is size-capped: at most 10 distinct records per source
  and 100 in all; past that records past the cap are dropped first, then reported ones, oldest
  first; a source never holds more than 3 still to report, and only past 100 in all (sources
  left unreported over several core versions) is the oldest one still to report dropped, so the
  list never outgrows what the page takes. The places under the cap are kept apart from the
  records, so dropping a record never frees one. A log file this core can't read is kept as it
  is: nothing is recorded or written, the journal says so, and Settings says to delete it.
  A failed write is said in the journal as the core's, never as the plugin's whose call made
  the record. The log's file is written only
  when what it holds changes (a new record, a new day, "once" becoming "several"), never once a
  poll, and written whole (a temporary file, then a rename). _(#37: "a local, size-capped log";
  spec review 2026-12-17, correctness 11)_

### Where records come from

- **REPORTS-16** A plugin's failure in its live code (its load's calls, starting a session, a
  poll, closing, its views) is recorded wherever the code runs: in the daemon (RetroArch's network
  commands, direct attach, views) and in a launch wrapper, which passes it to the daemon as a
  `bridge:problem` message holding only the record, which the wrapper's core made from its own
  loaded manifest and the daemon checks against the record schema (a plugin record, no text).
  The wrapper sends each distinct record once, queued until it is connected (an older wrapper sends none until the game is relaunched).
  A call refused because the plugin is already switched off records nothing new; a description
  the core refuses at load is shown in the cog, as today, and an install's check records
  nothing. _(#27 review, findings 8, 11; spec review 2026-12-17, correctness 9-10)_
- **REPORTS-17** An uncaught exception or unhandled rejection in the daemon (`mabel serve`
  only: not a launch wrapper or a worker), or a failure of its start, writes a record before the
  daemon exits with 1: the kind (`uncaught-exception`, `unhandled-rejection`) and up to 3 frames
  of the daemon's own bundle, read from the error's stack after its own header line (the exact
  `name: message`, so the message can't forge a frame) and named, as the record is written,
  through the source map shipped beside the bundle as a repo-relative source file and line; a
  frame that doesn't resolve is dropped, and a thrown non-Error gives the kind only. No message.
  A crash whose message holds `C:\Users\tester\` and a forged frame gives a report with no
  `Users`, no message and not the forged frame. _(#37 review, finding 10; spec review 2026-12-17,
  security 1, correctness 6-8)_
- **REPORTS-18** The page's uncaught errors and unhandled rejections send the PC only the kind,
  the file name of the app's own script under `/assets/` on the page's own origin, and a line and
  column in it, never the message or the page's address. An uncaught error's position is the
  error event's own file, line and column; a rejection's is the first frame of its Error's stack
  after the header line (Chrome's `at f (url:l:c)` and WebKit's `f@url:l:c`); a rejection that
  isn't an Error has none. The PC keeps the position only as the source file and line that the
  script's map in its current web build resolves it to, when the record is written; otherwise the
  record has no position. A page error whose message holds a plugin label, a forged frame and
  the LAN address gives a report with none of them. _(#37 review, finding 9; spec review
  2026-12-17, security 1, 4, correctness 6, 16)_
- **REPORTS-19** A game named for RetroArch's network commands (macOS's planned way of
  reading; not started on Windows, WINMEM-12) that can't be read records the console, when one was recognised, and the reason, one
  of: no plugin reads it, its build isn't one a plugin verified, the console isn't read through
  network commands, its memory wasn't found (RetroArch answers but holds none of the console's
  RAM), reading it through RetroArch failed (any other failure of the attach). The reason is the branch of the reader's code that
  gave up, never read from a message or a detail text. RetroArch not answering, or running
  another game or its BIOS, is expected and records nothing. No file, disc or process name and no
  RetroArch reply. _(#37 review, finding 11; spec review 2026-12-17, security 8, correctness 14)_
- **REPORTS-22** The daemon bundle's source map (`dist/mabel.mjs.map`) and the web build's
  (`dist/web/assets/*.js.map`, not linked from the scripts), positions only with none of the
  sources' text, are built, deployed to the PC and packed in the tester's zip. The web maps are
  served on the home network like the rest of the app, which is open source.
  _(spec review 2026-12-17, correctness 7)_

### The daemon's own log (`packages/daemon/src/loop-watch.ts`)

- **REPORTS-28** When the daemon's event loop is held for 500 ms or more (pages, sockets and
  `/healthz` all wait on it), the daemon's log says so once per episode (blocks less than 10 s
  apart are one; within one, again only for a block at least twice the longest said), naming
  how long (adding "or the computer slept" from 60 s, which Windows' clock counts), and the core's name for the periodic task that held it when
  one ran that long (the process scan, direct attach, the emulator memory read), or for the route whose
  answer did ("the answer to /api/permissions": the core's own route table's path, never the
  request's). A look that awaits a plugin's open runs what comes after the open (the memory and
  the session) under the same name, since a name times only to a look's first `await`
  (`afterOpen`, `attach/open-step.ts`; held by the REPORTS-28 tests of `process-attach.test.ts`,
  `direct-attach-scan.test.ts` and `netcmd-attach.test.ts`; the program reader shares the helper,
  untested on its own). The line holds
  only that name and numbers, never a plugin's text. Not a record. _(2026-12-19: the process scan
  held the loop for seconds at a time, a static file stalled mid-response, and nothing said so
  until the daemon was paused in the inspector, f57f2d35)_
- **REPORTS-29** One look of the process scan over this machine's processes, with node processes
  among them, reads at most 64 KiB of any one executable (`/proc/<pid>/exe`) and none whole:
  build ids from headers and notes, never a symbol table. _(the same stall: node's symbol tables took about 0.35 s a process)_

### The plugin's own words, on the PC's own page (`packages/web/src/panels/ProblemReport.tsx`)

- **REPORTS-26** On the PC's own page, Settings → Report a problem's problem list shows under a plugin's
  problem what the plugin's code said when it threw (its error's message), the latest the daemon
  was given for that problem, as one line above its status: "The plugin said: “<its words>”",
  the label muted like the row's other details and the words in quotes, so they can't run on as
  Mabel's. A failed read says "The plugins' own words couldn't be read from the PC." The
  PC's own page is `isThisComputer` (`packages/daemon/src/network/access.ts`: a loopback socket, a
  loopback Host, no proxy header). A phone or tablet never gets it: it may be a guest's, and a plugin's text can carry
  what it read from the game's process (`.claude/rules/security-design.md`).
  - **Only the PC's route carries it:** `GET /api/problems/messages`, PC only (PAIRING-43),
    answering `{ messages: [{ id, text }] }` keyed by the problem's id in `/api/problems`.
    It is never in `/api/problems`, a record, the problem log's file, a report, the GitHub
    link or the clipboard: a report built from the same records with a canary in the plugin's
    message holds none of it.
  - **Hostile text, shown plainly:** only the message of a plain throw (a thrown string, or an
    error's string message; no stack). Never core-made text: an invalid state's, an interrupt's,
    an engine limit's or a refused hook's message is the engine's or the core's, and a thrown
    value with no text has none. The core turns every run of white space into one space, removes
    control and formatting characters (bidirectional overrides, zero-width joiners), blank
    fillers and lone surrogates, cuts a run of combining marks to its first (stacked marks draw
    over the rows around), and keeps at most 300 characters, ending a longer one with "…". The
    page shows it as plain text, never as Markdown, a link or HTML.
  - **Kept in the daemon's memory only,** never written to disk: a restart forgets it (the PC's
    log still has it). A launch wrapper sends it beside its `bridge:problem` record; an older
    wrapper sends none, and the line is left out.
  - _(#27 UI plan, 2026-12-13. #27's revised design said "on Mabel's screens on the home
    network"; narrowed to the PC's own page on 2026-12-19 because, since pairing (2026-12-18),
    any paired device can open Settings and only the PC is surely the player's.)_

### The routes (`packages/daemon/src/problems/problem-routes.ts`)

- **REPORTS-20** `GET /api/problems`, `POST /api/problems/page` and
  `POST /api/problems/reported` refuse another site's page (`fromOwnPage`) and a Host that isn't
  this machine (`allowsHost`), and take only bodies under 2,000 characters that a zod schema of
  enums, patterns and bounded integers accepts. _(#37 review, findings 9, 15)_

### The stopped line (`packages/web/src/ReadingStoppedLine.tsx`, `packages/daemon/src/reading-stopped.ts`)

- **REPORTS-25** When the plugin reading the running game fails a read, a line sits under the tabs on
  every page that says so (REPORTS-58, 59), then **Details**. Without it the page keeps the last state
  it was given and just stops changing, so it looks live.
  - **What fails a read:** a fault the core recorded in the plugin's `poll` (a throw, a broken
    limit, an invalid, unparseable or oversized state), in the daemon or in a launch wrapper
    (`bridge:reading-stopped`, sent once a run of failed reads, after its `bridge:problem`). A
    failure in the pack's views, or in starting or closing a session, isn't one: the reads go on.
  - **The names are the plugin's listing,** as the daemon loaded it: the plugin's `name` and the
    game's `title` from its manifest (Ship of Harkinian's runs to two or three lines on a phone). The line
    holds nothing the plugin's code said: no message, no stack, no state (`security-design.md`).
    A plugin or game the daemon's manifests don't list gets no line (the daemon logs why).
  - **Details** opens Settings → Report a problem (SETTINGS-822), scrolled to that problem's row, marked; a row the list
    no longer holds (the log is unreadable, or the record was dropped) opens that page at its
    Problems. It is at least 44 px tall. The row stays in view while Settings above it is still
    laying out (its sections can grow after the page opens): it is brought back each time it moves,
    until it has kept still, inside the viewport, for 0.4 s, for 3 s at most, and never after the player scrolls, taps
    or presses a key (#137: one scroll landed in WebKit with the row thousands of pixels below).
  - **It goes** when the game's next state is read, when the game stops, when the player takes the
    permission away or an update pauses it (SETTINGS-121), or when a launch wrapper takes the game over;
    a screen that connects while it's up is told in `hello`.
  - **Only for a game that may be read:** what a launch wrapper says of a blocked game, or of one with no
    yes, raises no line. Nobody would be trying again.
  - **Its colour** is the bar's ordinary one (`--accent-text`) while Mabel tries again by itself, and the
    theme's danger colour (`--danger`, `--danger-text`), as a refused pairing link's, once the player has
    to start the game again: either way the text reads at 4.5:1 or more on the line.
  - **No "Offer to report problems" switch:** Report a problem stays as it is, since nothing is
    sent until the tester sends it.
  - _(decided by the maintainer, 2026-12-20, #27: "1-ok", "2-ok", on the design sheet's two
    calls; the words and the colour by the maintainer, 2027-01-02, #1596: "looks good", to the picture of
    all three states, in place of a red "<plugin> stopped reading <game>.")_
- **REPORTS-58** While Mabel will try again by itself, the line says "Mabel lost track of <game>. Your game
  isn't affected, and Mabel is trying again." When the next try is a minute or more away it ends "and Mabel
  tries again in 4 minutes.", counted down by the page, rounded up. It isn't red, since nobody has to do
  anything. Details opens the problem's row, which names the plugin. The plugin's name is not in the line:
  five plugins have their one game's name, so Doom's read "Doom stopped reading Doom."
- **REPORTS-59** When Mabel won't try again until the game is started again (PLUGINLOAD-32), the line is red
  and says "Mabel can't read <game> any more. Your game isn't affected. To try again, save and restart
  <game>." A wait, however long, never says this.
- **REPORTS-60** A game that runs while nothing of it has been read has a page of its own in place of the
  empty one: "<game> is running" over "Mabel can't read it yet, and is trying again. It'll appear here by
  itself.", with the minutes as in REPORTS-58. Given up, it says "Mabel can't read <game>" over "Your game
  isn't affected. To try again, save and restart <game>." Details is under the words, and the line under the
  tabs is not there too: one place says it. The game's first state takes its place. Settings' first card
  (SETTINGS-897) says the same title and words.
- **REPORTS-61** What goes out for this is one more field beside the line's names, `retryInMs`: the
  milliseconds until the next try (0 for a read that failed without a switch-off, tried again at once), or
  null when there is none until the game starts again.
  - **The core sets it,** from its own count of restarts; the plugin sends no part of it.
  - **It goes** to the paired screens, and from a launch wrapper to the PC's Mabel over the socket of
    REPORTS-31. It is told again when it moves, within about a second (a restart that fails moves it with no
    failed read to tell of it), not as it runs down. A screen that connects later is told what is left.
  - **A wrapper or service from before the field** says no time, and the line then ends "is trying again".

Beside REPORTS-25, from its security review (#137):

- **REPORTS-30** The names are plain and short, at the boundary and again at the line. A manifest's
  plugin `name` and game `title` are each one plain line of at most 80 characters (no control,
  bidirectional or other format character, no line break), or the manifest is refused; the line
  cleans both once more (`plainPluginText`) and gets none if a name is empty once cleaned.
- **REPORTS-31** Over the IPC socket only a launch wrapper that introduced itself (`bridge:hello`
  with a live pid, pinned to its start time) may raise the line (`bridge:reading-stopped`); a
  connection that sent no hello, or whose pid had gone, is ignored (warned once). **Decided
  choice (not the maintainer's, taken as the most restrictive that fits):** the daemon launches
  no wrapper (the player's Steam launch option does), so "introduced" is the strictest check there
  is, on a socket already owner-only (0600 in a 0700 folder). The hello's pid is the wrapper's own
  word, so this stops a stray connection, not a same-user process that lies.
- **REPORTS-53** A game whose plugin the sandbox switched off (it broke a limit: a poll that stalled
  past its time, too much memory, stack or game memory read) is read again without being relaunched.
  The reader closes the dead session and opens a new one on the game it still holds, at its first
  poll once the plugin may restart, and the line goes with the next state (REPORTS-25). All five
  readers do so the same way (`sessionOn`): the launch wrapper, the direct attach, the emulator and
  program readers on Windows, and RetroArch's network commands. The session itself says it is
  dead (`switchedOff`), never a message read for its words, so a read that merely failed keeps its
  session. A poll that returned its state too late, having switched the plugin off, gives none:
  that state would take the line down over a dead session. The pack's views ask for the same restart,
  since under a launch wrapper the daemon opens no session of its own. _(2026-12-28: twice on the gaming PC a stalled poll under load froze the page until the
  game was relaunched)_
- **REPORTS-54** Until the plugin may restart, nothing of the game is read, no session is opened,
  and nothing more is logged or recorded. The reader never says the game stopped: the line stays up,
  and a daemon that restarts meanwhile is told of it again. A game that exits meanwhile stops as usual.
  - **A reader that had a session keeps the game open,** and polls the dead session, which answers
    nothing. That poll puts the line up, once, when another call than its own switched the plugin
    off: the pack's views, or another game of the plugin.
  - **A reader whose first session never started opens nothing** until the plugin may restart: the
    wrapper and the direct attach leave the process closed, the emulator reader opens and searches
    no emulator, the RetroArch reader asks it nothing, and the program reader neither opens the game
    nor counts a decline ("the plugin did not start"). No line is up then, since no reading had
    begun.
  - **A new session that fails to start,** the plugin not switched off, is tried again after
    1.2 seconds, then at gaps that double to a minute, not at every poll. What a plugin says as it fails
    to start, or to restart, is one line of at most 500 characters in the log.
- **REPORTS-55** When a plugin may restart depends on the first limit it broke.
  - **A stall** (a call past its time budget that worked for no more than 2 s) restarts at once. Each further one within
    the hour waits 30 seconds, then twice as long each time, up to 15 minutes, counted from when the
    plugin was switched off.
  - **Two minutes of good reading in a row start those waits over,** at 30 seconds. A read is good when it
    gives the game's state. A read that fails, any switch-off, and 5 seconds with no good read start the two
    minutes again, so a plugin that stalls every few reads gets none of it. For a game started through Mabel
    the reads are in its own process, so they don't shorten the service's waits after a stall in the plugin's
    views.
  - **Any other limit, or a call that worked for over 2 s,** gets 3 restarts an hour, and stalls don't use
    those up.
  - **A restart whose load fails** is judged by what broke the load.
  - **Why:** a slow PC can make a good call work past its time, as a level loads (waiting for the PC isn't work,
    REPORTS-63), and 3 an hour for everything could cost a player up to an hour of reading. Now such a stall costs at most 15 minutes.
  - **What it holds back:** at most 8 restarts an hour for stalls and 3 for the rest; for a plugin that reads
    well for two minutes between its stalls, about 34 in place of the 8. That bounds how
    often a runaway plugin holds the daemon up, not how long each time: a plugin that catches its own
    out-of-memory errors held the thread for 18 to 58 seconds in a review's probe (2026-12-28), since
    the engine hardly asks the clock then. That is older than these restarts, and is #943.
  - _(decided by the lead's agent and the lead's review, 2026-12-28; not the maintainer's ruling. The two
    minutes: the lead's ruling too, 2027-01-02. On a PC that kept stopping for a moment, one game's reading
    stayed off for ten minutes though it read well in between.)_
- **REPORTS-63** **A PC that a game keeps busy stops no good reading.** Each call while a game is read is held to its own
  thread's work, as a load is (PLUGINLOAD-34): a poll to 1 second (REPORTS-65), the start and the end of a session and a
  pack's views to 250 ms. What other programs take of the PC isn't in it.
  - **The wall's clock stands behind it**, for a call that hangs: 3 seconds for a poll, 2 for the others
    (`SANDBOX_LIMITS.pollWallMs`, `callWallMs`). Code the engine can't interrupt is stopped half a second after them
    (PLUGINLOAD-32).
  - **While one call takes that long** the game itself goes on. Under a launch wrapper only the reading of that game
    waits: the page keeps its last picture, and everything else Mabel does goes on. Where Mabel's own process
    reads (on Windows, over RetroArch's network commands, to fill in what a wrapper leaves out, and for every pack's
    views), its pages wait too.
  - **A call that really works too long is stopped as before**, and counted as before (REPORTS-55).
  - **Windows** counts a thread's work in steps of about 16 ms, so a call may be stopped up to a step early or late.
  - A browser can't tell a thread's work, and the demo counts the time that passes, as before (DEMO-79).
  - A map build's calls keep their 10 minutes by the clock (`ASSET_LIMITS`).
  - Held by: `call-work.test.ts`, on two clocks that move apart. _(#1627, 2027-01-02: a newcomer's Map stopped again
    and again. On a laptop given 2 processors with 6 busy programs, 9 polls of 288 passed 250 ms by the clock, the
    longest 660 with 169 of work. In a virtual machine with its processors taken, 732 and 228)_
- **REPORTS-64** **One late poll among hundreds is not told to the page.** A first stall (REPORTS-55) restarts
  at once: the page keeps its last picture, no stopped line comes up (REPORTS-25), and a launch wrapper sends
  no `bridge:reading-stopped`. The problem is recorded and the log says it, as before.
  - **One that has to wait for its restart puts the line up**, until the game is read again.
  - **One passed over whose game can't be read again after all** (its restart fails, its session won't start) puts the
    line up then.
  - **Every other failed read is told at once, as before**: a broken limit of another kind, a plugin whose engine had to
    be stopped from outside (PLUGINLOAD-32), a poll that throws.
  - Held by: `call-work.test.ts`, `switched-off-readers.test.ts`, `problem-sources.test.ts`. _(#1627)_
- **REPORTS-65** **A poll may work for 1 second, and no longer.** The poll that reads a whole new level works longest, and
  a restart reads that level anew, so passing one over (REPORTS-64) doesn't help it.
  - **Nothing past the second is let pass**, also not a poll that its engine couldn't stop and that ended by itself: a
    poll comes again and again. The other calls keep their allowance of twice their time (REPORTS-10).
  - **A poll that worked for over 250 ms is in the log**, at most once a minute, so a slow plugin is still found.
  - Held by: `call-work.test.ts`. _(the lead, 2027-01-02, #1627. The most a good poll worked: 599 ms in a virtual machine,
    575 on a laptop short of processors and memory; with 250 ms three in a row were stopped there, and the line came up.
    The most of a pack's views was 98 ms, so they keep their 250)_
- **REPORTS-66** **A plugin near the limit leaves Mabel its share.** Each tick of a reader is followed by a rest at least as
  long as the tick worked, counted from its end, with all that it did: the poll, the views of what was read, a plugin's
  restart, a session's start. So a reader holds its thread for half of the time at most.
  - **The views of a launch wrapper's states rest in the same way**: Mabel's own process works them out as the states
    come. A change of place, items or flags within the rest waits for its end and then shows the latest state, so it is
    late by the rest at most, and never lost unless the game stops first. An ordinary one still goes at once.
  - **Every timer that reads goes by it** (`runTicks`, `TickPace`): the launch wrapper's, those of the daemon's own readers,
    and RetroArch's. Mabel's own read that fills in what a wrapper leaves out gives its last answer within its rest.
  - **An ordinary tick still comes every 200 ms**: its rest is over long before.
  - Held by: `tick-pace.test.ts`, `direct-attach-scan.test.ts`, `views.test.ts`. _(the lead, 2027-01-02, #1627)_
- **REPORTS-42** Settling the row into view (REPORTS-25) scrolls to it again whenever it is off
  screen, whether or not its top moved since the last frame: a scroll cut short while the page
  below was not laid out leaves the row off screen and still, and the page then grows below it
  (#373, WebKit). The 3 s limit still ends it.
- **REPORTS-52** The demo's Details check (REPORTS-25) measures in one wait in the page, longer
  than the 3 s settle limit, and a failure prints the row's top and bottom, the window's height,
  the scroller's `scrollTop`, `scrollHeight` and `clientHeight`, how long it waited, whether About
  was open and the row marked and focused, and the settle limit (#373). It passes on no less.

### A Map a device can't draw

- **REPORTS-56** When a device refuses the Map's 3D picture, its page tells the PC `map-not-drawn` and one
  word of the core's own, once each in a page's life: `no-context`, `no-shader`, `upload-refused`,
  `gl-error` or `contexts-lost`. The PC keeps it as a page problem, and a report says it in words. The
  error's text, the device, the game and the floor are not sent. Goes out: the word alone, chosen by the
  core's code; to: the player's PC, and to Mabel's tracker only in a report the player sends.
  _(2026-12-30: a Map stood empty on an iPad and nothing on the PC could say why)_

### The load's time budget

- **REPORTS-57** A plugin's `describe`, called once as the plugin is loaded, is held to the load's time
  budget (8 s, `SANDBOX_LIMITS.loadMs`; 3 until 2027-01-01, PLUGINLOAD-34), not to a live poll's (1 s of work, REPORTS-65): how long it takes grows with the
  games in the plugin, and on a busy PC a plugin was refused with every one of its games.
  - **A `describe` that takes 1 s** loads the plugin, which stays on, with no problem recorded.
  - **One past 8 s** is refused with the reason it has always had (`describe` interrupted, and the
    plugin switched off).
  - **Every other call keeps its budget:** a poll of 600 ms still switches the plugin off.
  - **The worst load is longer:** each of the load's two steps (evaluating the code, then `describe`) has its own 8 s, so a load can work for about 16 s before it is refused.
  - **The asset sandbox:** asked its games at the load, it has its load's 10 s (PLUGINLOAD-26); a build's first
    call (`listAssets`) is held to `ASSET_LIMITS.callMs` (600 s), and is unchanged.
  - _(#1200, 2026-12-30: a laptop at a load of 18 measured the call at 143 to 166 ms, and once at 577 ms)_

### Not built yet

- _REPORTS-23 (not built: needs the manifest's `issues` field, an `SDK_API` bump) A plugin's
  record can be reported to its author's tracker on an allow-listed forge. Today every report
  goes to Mabel's tracker, with each record's `fault`._
- _REPORTS-24 (not built: needs a pinned source map in the plugin's manifest, an `SDK_API` bump)
  A plugin frame is named through the plugin's own pinned source map. Today it's the line in the
  released `live.js`, which the author has at the release's tag._
