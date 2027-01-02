# pack-show: a pack's pages without the game

`node tools/pack-show.mjs` (#1189) is a developer's command: it serves a plugin's built folder and a file of
saved or made-up states from a daemon of its own, opens the app on a phone and an iPad, and writes one
labelled sheet of pictures per screen size. Until then each game's helper for this was scripted by hand
(Resident Evil 3, Final Fantasy VI and IX, Resident Evil 4). It is a tool of the repo and nothing a player
runs: no shipped file lists it. The parts that can be wrong without a browser (the arguments, the states
file, the data-folder refusal, the sheets' layout and words) are in `tools/pack-show-plan.mjs` and held by
`tests/pack-show-plan.test.ts`; the part that starts the daemon and the browser is `tools/pack-show.mjs`.

Where a part names something Mabel already holds, the tool reads it there: the daemon and its plugin stream
are `tools/demo-open-daemon.mjs`'s, the spoiler seed is `tools/demo-spoilers.mjs`'s, the tab names are
`tools/ui-check-nav.mjs`'s.

## Asking

- **PACKSHOW-01** The command needs the plugin's built folder (`--plugin`), the states file (`--states`),
  the built maps' folder (`--maps`), the tabs (`--tabs`, comma-separated), the spoiler level (`--spoilers`)
  and the folder the sheets go to (`--out`); `--data` and `--engine` (`webkit`, the default, or `chromium`
  where Playwright has no WebKit) are optional. Anything missing, given twice, or not a known flag is named in
  one plain line, and every such line is given at once, never one at a time.
- **PACKSHOW-02** The tabs are Map, Inventory, Missions and Reference (`map`, `inventory`, `missions`,
  `reference`), each at most once, in the order asked. Chat is refused with its reason (no player's AI is set
  up in a daemon of its own), and any other word is named as not a tab.
- **PACKSHOW-03** The spoiler level is `found`, `left` or `all` (the app's three levels, copied here with a
  test that fails when the sdk's list differs); any other is named.

## The states file

- **PACKSHOW-04** The file is JSON: `{ "gameId": "<id>", "states": [ { "label": "<words>", "state": { … } } ] }`.
  What is wrong with it is listed by place (`states[2].label`), all at once: not JSON, no `gameId`, no
  states, a label missing or empty, a state that isn't an object, a `gameId` that is not a plain name (letters,
  digits, dots, dashes and underscores, not starting with a dot: it names a folder and a file, so no separator
  and no `..`).
- **PACKSHOW-05** A state carries its `phase` and its `provenance`, as the game's wrapper streams them; one
  without is refused by place. The tool fills in nothing the state lacks.
- **PACKSHOW-06** Labels are unique, and so are their file-name forms (lower case, letters and digits joined
  by single dashes): two labels that make one name are refused, naming both.

## Never the player's

- **PACKSHOW-07** A data folder given with `--data`, and the folder given with `--out`, are refused when they
  are, hold or lie inside one of the player's folders: the data, config and cache folders under their home
  (the same layout on Linux and Windows), and any folder the environment moves them to (`MABEL_INSTALLED_DIR`,
  `MABEL_LOCAL_ASSETS_DIR`, `MABEL_PLUGINS_DIR`, `MABEL_APP_DIR`). A folder is compared as what it really
  is: a relative path is made absolute first, a symbolic link (of the folder or of one above it, existing or
  not yet) is followed, and on macOS and Windows capitals don't tell two folders apart. The refusal names the
  folder it collides with.
- **PACKSHOW-08** A data folder given is new or empty: the tool writes into it, and never over something
  already there.
- _PACKSHOW-17 (not built: a run by hand holds it) With no `--data` the command makes a new folder in the
  system's temporary folder and removes it at the end._
- **PACKSHOW-15** The daemon of its own is started with none of the caller's `MABEL_*` or `XDG_*` settings,
  and with every folder it reads or writes (home, config, data, cache, installed plugins, local assets, plugins)
  under its own home, whatever the player's environment holds; only what the tool itself names is added. The
  environment is never printed. `tools/demo-open-daemon.mjs` takes it from the same function, so the demo's
  daemons are as apart from the player's.
- **PACKSHOW-18** The copy of the maps the daemon of its own reads has a build record beside it
  (`.last-build.json`) that names the plugin given as the one that built them, in the form the daemon keeps
  (`tools/demo-build-record.mjs`'s): so a sheet's picture carries no "has an update" or "Rebuild" strip and no
  "built with an older version" note. A plugin that builds no maps gets no record. A record the copy already
  held, a link included, is replaced and never written through.
- **PACKSHOW-19** The folder given with `--maps` is never changed: what the command holds is a copy, and the
  record is written into the copy alone. A test with a fake folder holds that no file of it differs afterwards.
- _PACKSHOW-20 (not built: as PACKSHOW-12) On a run by hand, no sheet picture carries the update strip or the
  older-version note._
- **PACKSHOW-21** A link (a symbolic link, or a Windows junction) in the folder given with `--maps` or
  `--plugin`, at any depth, or the folder itself being one, is refused before anything is copied, and the refusal
  names the link and the flag: a link could lead into the player's own folders (their `local-assets` for a game,
  say), and a copy that follows it, or a daemon that reads it, would read them. The refusal is listed with every
  other problem before anything starts. The tests run on a real disk (a real link, a nested one, a link as the
  folder itself, a record that is a link). `tools/demo-open-daemon.mjs` does this only when the tool asks
  (`refuseLinks`, which `pack-show` passes); the demo's own runs leave it off, as they copy the repo's own fixtures.
- **PACKSHOW-22** A command ended by SIGINT (Ctrl-C), SIGTERM (`kill`) or SIGHUP (the terminal closing) stops its
  daemon, closes its browser and removes the temporary folder it made, in that order, and ends with the shell's
  code for the signal (130, 143, 129). A folder given with `--data` is never removed, a second signal while the
  first is answered changes nothing, and a stop that fails is said without keeping the others from running. A test
  runs a stand-in tool that makes the same calls for its home, daemon and signals as the command does, kills it with
  SIGTERM, and holds that no daemon, open port or temporary folder is left. A browser still starting when the signal
  comes is not closed by the tool: it ends when its parent does.
- **PACKSHOW-23** The environment of a daemon of its own (`measuredEnv`, shared with the measuring tool) puts the
  Windows folders under its home as well: `USERPROFILE`, which is where Node on Windows reads the home folder, and
  `APPDATA` and `LOCALAPPDATA`, whatever the player's are.
- **PACKSHOW-24** The sheets are made from the player's game files, and the usage text says so. `--out` inside a git
  work tree is refused when git does not ignore the sheets' paths (asked of `git check-ignore`), and inside git's own
  folder always; outside any work tree, or with no git, it is allowed. A test asks through an injected runner, and
  once of a real repo with a `.gitignore`.
- **PACKSHOW-25** The command as a whole, run with a made-up home, ends with exit 1 for an `--out` that is the
  player's own folder, names it, and makes no folder there.
- **PACKSHOW-26** What a daemon of its own was given is read from a stand-in daemon started by the same function as the
  command uses: none of the caller's `MABEL_*` settings, and no `XDG_*` setting of the caller's, and every folder under
  its home.

## The sheets

- **PACKSHOW-09** There is one sheet per screen size, a phone (390 × 844) and an iPad (820 × 1180), named
  `<game id>-<screen>-<level>.png`. A sheet's rows are the states in the file's order, its columns the tabs
  in the order asked; each row is headed by its state's label and each picture sits under its tab's name.
- **PACKSHOW-10** No picture on a sheet is drawn wider than 480 px, and each keeps its screen's shape (the
  iPad's are scaled down, the phone's are not); the sheet's size is what the rows, columns, labels and gaps
  add up to, with nothing laid over another.
- **PACKSHOW-11** A sheet's page writes each label, tab name and the game id as text, never as markup: a label
  with `<`, `&` or a quote is shown as typed.

## Not built as a test (a run by hand holds them)

- _PACKSHOW-12 (not built: needs a built daemon and WebKit, so a run by hand holds it) The daemon of its own
  listens on a port the system says is free, with a home, data and socket folder that are its own, and never
  attaches to a game running on the machine._
- _PACKSHOW-13 (not built: as PACKSHOW-12) A tab the pack doesn't have is said on the sheet in its cell
  ("no <tab> tab in this pack"), never left blank or drawn as another._
- _PACKSHOW-14 (not built: as PACKSHOW-12) The command prints no environment variable and no path of the
  player's._
