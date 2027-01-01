# What Mabel promises

Mabel is a second screen for the game you are playing. These are the things it holds to. Under
each one is what holds it: a test, a written requirement, or the code. Where we can't prove a
promise yet, we say so instead of making it.

## Safe to run

### 1. We only read

Mabel looks at your game's memory and never changes it. It does not write to your game's files
or saves: a plugin can't write files at all, and what a map build makes Mabel writes into its
own folder. On Windows it asks Windows for read-only access, and only to emulators it knows, and to the PC games on its own list, once you've said yes to that game.

- Held by: the asset store's `at()` ([store.ts](packages/daemon/src/assets/store.ts)) and the sdk's
  [assets-core](packages/sdk/src/host/assets-core.ts) (a build writes only under names Mabel
  picks, as a plain relative path inside its own folder; `at()` refusing `..` and absolute paths is
  tested in [store.test.ts](packages/daemon/src/assets/store.test.ts), and no test holds the rest),
  [WINMEM-01](docs/specs/windows-memory.md) and [OSPROC-04](docs/specs/os-processes.md)
  (Windows asks for read access only), [WINGAME-01, 07 and 10](docs/specs/windows-games.md) (a PC
  game is opened only if it is on the core's own list, and read only after your yes. The question and every read are for the exact run you were shown, and a
  yes is remembered for that game's exact build until you take it back;
  [a test holds the wording](tests/principles.test.ts)), and
  [a test that fails if a source file it reads names a way to write to another program's memory on
  one line](tests/no-memory-writes.test.ts).
- What the test can't see: it is a net, not a proof. It reads the code's text line by line, so a
  call split over lines or built from pieces, a native add-on, numeric open flags, macOS calls
  (`vm_write`, `task_for_pid`) and anything under a `tests/` folder get past it. It reads
  `.ts .tsx .mts .cts .mjs .cjs .js .py .sh .ps1 .service .c .h` files and the extensionless
  scripts directly under `deploy/`. Reviewers check for the rest.
- One exception, for developers: `mabel drive` is a testing tool built from the
  repository. It can press keys into a window, send RetroArch any command it takes, pause and resume a
  program (`freeze` and `thaw`), change memory in an emulator it starts itself, and put a save
  into an emulator's own profile (`headless save-import`, and `attract --save`), to test a plugin.
  It does not run unless you type it, and it is not in player builds: it is a separate file
  (`mabel-drive.mjs`) that player builds (the release packages, the tester zip, the installers
  and the Windows launcher) leave out. The developer's deploy to the gaming PC ships it on purpose:
  that is the developer's own test machine, and `gs-game` needs it
  ([#337](https://github.com/mabelguide/mabelguide/issues/337),
  [a test holds it](tests/drive-not-in-player-build.test.ts)).
  Its code is [named in the test](tests/no-memory-writes.test.ts) as the one place allowed to.
- On Linux, Mabel starts your game itself, through a small wrapper, so it is allowed to read it.
  The wrapper starts the game; it does not write to it. Review holds that: the scan reads the
  wrapper scripts directly under `deploy/` for the same names, but no test checks what they do.

### 2. We ask first

Before a plugin builds maps from your files, Mabel shows which folders and files it wants and
waits for your yes. A plugin that later wants more asks again.

- Held by: [FILES-09 and FILES-10](docs/specs/plugin-files.md): the PC refuses to start a build
  until you have said yes, not just the page.
- Reading a game's memory has its own yes per plugin and game (the plan is in
  [SETTINGS-107 to 120](docs/specs/settings.md)). On Windows no game or emulator is opened for
  reading before your yes. On Linux it is only partly built: the launch wrapper opens the game
  before Mabel can ask, and the PC then drops what it read.

### 3. Plugins are boxed in

A plugin runs in a sandbox with no network and no way to start programs. It gets only what it
asked for and you allowed, and the files it reads are handed to it by Mabel. Anything it needs
from the internet is fetched by Mabel, from an address the plugin names, and checked against a
fingerprint the plugin published before any plugin code sees it.

- Held by: [the sandbox's tests](packages/sdk/src/host/live-sandbox.test.ts) (no `fetch`, no
  `process`, no `require`), and [the download check](packages/daemon/src/assets/downloads.ts).
- What a plugin can still do: if it can read the game, it can put what it read into the words it
  shows you, and those reach your screens (and Chat, if you use it). We treat everything a plugin
  says as untrusted ([the rule we work to](.claude/rules/security-design.md)).
- Mabel itself is fenced in less on Windows than on Linux. On Linux the program runs under a
  [locked-down service](deploy/mabel.service) (no debugging calls; in your home folder it can
  write only to its own Mabel folders, and it cannot see the folders that hold keys, browsers
  and Steam logins, but most of the rest of home is readable). On Windows it runs with your own
  rights. [#230](https://github.com/mabelguide/mabelguide/issues/230) is the plan to close that gap.

### 4. It stays at home

No account: Mabel has no sign-in. It sends no usage reports; the list below is every request
it makes to the internet, apart from `mabel drive`
([#337](https://github.com/mabelguide/mabelguide/issues/337)), the developer tool in the same command,
which downloads BizHawk from GitHub when you ask it to run one. Chat is the one way what you are doing in a game can leave your PC, and only when you set up
an AI yourself: your device talks to the AI you chose, and the PC relays nothing. Each question sends
your AI where you are, what you have, your progress, who is nearby, the map's pins, what's in the
room, the guide's lines about it, your notes from every area, and the last messages of the chat.
Notes that look like a key are left out, but Mabel can't spot every secret: don't keep passwords
or keys in notes.

- Held by: [CHAT-03](docs/specs/chat.md) (straight from your device to your AI),
  [CHAT-28 and CHAT-30](docs/specs/chat.md) (what a question sends, and the notes left out),
  [SETTINGS-34 and 36](docs/specs/settings.md) (spending needs a limit you chose),
  and [REPORTS-05](docs/specs/reports.md) (the PC never sends a problem report anywhere; you do, by
  tapping).
- It does go online for these, and only these:
  - **Plugins you install.** The zip, from GitHub for the plugins we list
    ([SETTINGS-91](docs/specs/settings.md)), or from the address you typed for one you add by
    address; and, for those, later checks for a newer version at that address.
  - **Files a plugin pins.** A plugin can name files to fetch for building maps. Mabel fetches
    them and refuses any that don't match the fingerprint the plugin gave.
  - **A guide site you save.** The PC asks that site once whether it can be shown inside
    Mabel, and keeps its small icon ([GUIDES-10 and 12](docs/specs/guides.md)).
  - **Mabel's own updates** (the Windows tester build): only the release files on
    GitHub, with a signature check ([UPDATES-10](docs/specs/updates.md)).
  - **Each installed plugin's own page, once a day.** A plugin of ours is asked for its newest
    `manifest.json` at its repository on GitHub, a plugin you added by address at that address;
    a GET with no query, cookie or body, a minute after Mabel starts (when the last check was over
    a day ago) and every 24 hours after, and a newer zip only when one is found
    ([PLUGINS-97, 98 and 100](docs/specs/plugins-separate.md)). The same switch as below turns it off.
    Nothing else goes with it. (#1434 goes on: the signed list below is replaced once this is complete.)
  - **Our plugins' updates:** a small signed list from GitHub, at most once a day and never while
    none of our plugins is installed (but for the first start's install, and when you press Check
    now), with a switch to turn it off ([PLUGINS-21](docs/specs/plugins-separate.md)). The switch
    is in Mabel's settings file for now: its row on the Settings page is not drawn yet
    ([PLUGINS-96](docs/specs/plugins-separate.md)).
- These requests tell GitHub, or the site, your address and that you asked. They carry nothing
  about your games.
- Held in part by a test: [PRINCIPLES-05](docs/specs/principles.md) fails when the code gains a
  network call that a named list of files doesn't cover. It reads the text of the `src` folders of
  the daemon, sources, web, sdk and drive packages only, and counts calls per file, not where they
  point. It misses a call spelled through an alias, a destructured import, bracket access, `.bind`,
  a spawn by absolute path, `new Request` or `new Image`, so it is a net, not a proof of nothing
  else being sent. The developer tool `mabel drive` also runs `ssh` and `rsync` to the gaming
  PC you name, outside this list. The [security audit](.claude/skills/security-audit/SKILL.md)
  looks for the rest.

### 5. Closed until you open it

Out of the box, only the computer Mabel runs on can reach it. Other devices connect after you
turn on sharing there, and even then a device sees and changes nothing of yours until you pair it on
the PC. Turn sharing off and only that computer reaches it again. The one exception is the very first device to open Mabel on a new install or after a factory reset: it becomes the primary device. Open Mabel on the PC first and that is the PC.

- Held by: [NETWORK-01 to 03](docs/specs/network-access.md) and
  [PAIRING-69 to 71 and PAIRING-82](docs/specs/only-paired.md).
- A service can be set to keep sharing on, as on the project's own gaming PC
  ([NETWORK-08](docs/specs/network-access.md)).

### 6. No copyrighted game material, ever

We don't ship or store any. Maps and pictures are made on your PC from your own copy of the game.

- Held by: [the rule we work to](.claude/rules/data-licensing.md), and
  [a check that fails if a walkthrough or other document is committed](tests/tracked-documents.test.ts).
- What we checked, 2026-12-23: a sweep of 12 repositories, the plugin release zips, the v2.4.2
  Windows zip and the latest npm sdk found no game artwork, audio, models, ROMs or discs. It did
  not open the 2.4.2 `Setup.exe` installer or older npm versions, and did not compare our
  written text with the games' or with guides, and it only sampled the numbers
  ([#306](https://github.com/mabelguide/mabelguide/issues/306) tracks the rest, and the first full run
  of the [copyright audit](.claude/skills/audit-copyright/SKILL.md)).
- No test fails on a game picture or sound added to the repository. The sweep is a tool a person
  reads ([copyright-sweep](tools/copyright-sweep.mjs)); a check that keeps it so is in #306.

### 7. Never "secure enough"

We look for ways data could leave your PC, and fix what we find. Here is what actually runs:

- Every night, [a dependency check](docs/specs/audit.md) opens an issue for each known problem in
  the code we use ([AUDIT-01 to 10](docs/specs/audit.md)).
- Changes are read by a [security reviewer prompt](.claude/agents/review-security.md) when the
  author runs `/review`, which the project's instructions ask for on any non-trivial change.
  Nothing forces it.
- A [full security audit](.claude/skills/security-audit/SKILL.md) is run by hand. We have not
  set how often; the list of when each was done is
  [docs/security-audits.md](docs/security-audits.md)
  ([#338](https://github.com/mabelguide/mabelguide/issues/338)).

## Good to use

### 8. It just works

Our aim: from install to a live map in ten minutes, without a manual, starting with Ship of
Harkinian. It is a goal, not a measured fact: we have not yet timed new players
([#308](https://github.com/mabelguide/mabelguide/issues/308) is the plan, and its last step is that timing).

### 9. The game comes first

Mabel should stay light. We have one measurement so far: idle, 2026-12-23, about 1.4% of one
core and 0.3 GB of memory; how it was taken was not recorded, so treat it as a rough guess. We haven't measured it while you play or while it builds a map, and no
limit is set or checked ([#339](https://github.com/mabelguide/mabelguide/issues/339)).

### 10. Your game, unspoiled

You choose how much to see for each game, and the choice applies on the map, the lists, the
reference and Chat.

- Held by: [SPOILERS-01 to 17](docs/specs/spoilers.md), including what Chat is told (SPOILERS-15
  and 16). Gaps we know of are open tickets, for example
  [#244](https://github.com/mabelguide/mabelguide/issues/244) and
  [#330](https://github.com/mabelguide/mabelguide/issues/330).

### 11. Right, or silent

A wrong tick is worse than none. When Mabel can't read something, it says "not tracked" rather
than showing it as missing, and it never invents a value to fill a gap.

- Held by: [the rule we work to](.claude/rules/fail-loud.md) and, for what you see,
  [ITEMS-24 and its neighbours](docs/specs/items.md).
- What we haven't tested is said in each game's own notes (its repository's README).

### 12. Plain words

Each message should say what happened and what to do next. Several requirements hold specific
messages in plain words (for example [FILES-06](docs/specs/plugin-files.md) and
[NETWORK-13](docs/specs/network-access.md)), but nothing checks every message. It is a habit we
review for, not something a test proves.

### 13. Finished beats many

One game done properly comes before three half done. This is how we choose work, not something the
code can check: see [the plan in #308](https://github.com/mabelguide/mabelguide/issues/308), and the
[game coverage report](tools/game-coverage.mjs) that shows how complete each game is.

### 14. Never an edge over another player

Mabel is for single-player games without anti-cheat. We build nothing for playing against other
people, and nothing that shows you a human opponent. Playing together is fine.

- Held by: [the rule for choosing games](docs/which-games.md), which people follow when they pick and
  review a game. It is not a check in the code: Mabel doesn't look at whether a game is online.

## For contributors and agents

A change that breaks one of these is refused and raised with the maintainer. It is never worked
around. Writing to a game's memory, files or saves, or sending it input, is out of the question in
anything a player runs. The rule is in [`.claude/rules/principles.md`](.claude/rules/principles.md),
and the security and UI reviewers check changes against this page.
