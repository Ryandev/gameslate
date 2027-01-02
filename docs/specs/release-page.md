# A release's page on GitHub

What a player reads on a release's page, every plugin's and the core's, from the next releases on; pages
already out stay as they are. Until 2026-12-30 each was a "Full Changelog" link and nothing else.

**Decided (the maintainer, 2026-12-30):** "can we have a series of bullet points per game? if nothing changed
for that game, just dont show the game", with the full change log on the page too, drafted by a small model
from the change log ("yes").

How it goes (`tools/release-page.mjs`, `tools/release-notes.mjs`, `tools/release-draft.mjs`, each plugin
repo's copies of them):

1. `node tools/release-page.mjs gather <version> --out <new file>` writes the log and the changed games to a
   file and prints a prompt (with `--maps-changed <game id>` for each game whose maps the release will say
   changed). The lead gives both to a small model (Haiku), then checks each line of its
   draft against the changes.
2. The notes go in as `release-notes/<version>.md`, before the tag. They are the one source: the page is
   made from them, and so is the core's tag message.
3. `node tools/release-page.mjs check <version>` says everything that would stop the release.
   `yarn release-plugins` runs it before the first release (RELPLUG-10).
4. The release workflow makes the page from the notes, and its publish job uploads it.

The notes:

```
# What is new, in one line

Do this first: Build the maps of Xenogears again from the cog.

## Xenogears

- Each of the 15 Gears has its picture.

Left out: plugin/psx-gpu.ts: only Xenogears draws with it
Lessons: tests.md
```

"Left out" and "Lessons" are for us, and stay off the page. A line indented by two spaces carries on the one
above.

## Security design (`.claude/rules/security-design.md`)

| What goes out | Controlled by | Goes to, through |
|---|---|---|
| The notes' title, first step and bullets | whoever writes them; read by the lead and the check | the release's page, public |
| The subjects of the commits since the last release, and their range | whoever committed: already public in the repo | the same page, folded |
| The gathered file: commit subjects, bodies and file names of a public repo | the same | the model the lead drafts with, given by hand |

No workflow calls a model or holds a key for one, and nothing is published that nobody read. A commit's
subject and the notes are text nobody trusts: never written into a script (RELPAGE-12) nor read as markup
(RELPAGE-08). The page is made before any dependency has run, in a job of its own, and the notes in
the signed manifests are held to the repo's by the job that signs (RELPAGE-11, 12).

## Criteria

- **RELPAGE-01** A release with no `release-notes/<version>.md` is refused, saying where they go and how to
  start them. The file holds a title, "Do this first", a heading per game with its bullets, "Nothing you'll
  notice", "Left out" and "Lessons"; any other line is refused, naming it.
- **RELPAGE-02** Every game whose shipped files changed since the last release (the highest `vX.Y.Z` below
  this one that its commit holds and players got, RELPAGE-13) has a heading, or a "Left out: <its id>: <why>". A heading for a game that
  didn't change is refused, and so is a "Left out" for one, whatever else the notes say. Tests, tools, fixtures, docs and `support.json`
  aren't shipped. A game's own entry in the plugin's manifest is.
- **RELPAGE-03** A changed file that every game shares (a console's reader, the sdk in `package.json`, the
  manifest's own lines) needs the heading "All games", or a "Left out: <path>: <why>". When only one game
  gets it, that line names the game in full ("Mario Party 3" doesn't name "Mario Party"), which may then have
  its heading. In a plugin of one game, whatever ships
  is that game's.
- **RELPAGE-04** A heading is a game's full name from the manifest, once, with 1 to 5 bullets.
- **RELPAGE-05** The title, "Do this first", the bullets and "Nothing you'll notice" hold no criterion id (by
  the prefixes the repo's specs and log use, so a gun called AK-47 is none; a release's own subject, which holds
  these words, isn't read for them), no `#` with a number (but not a number of one or two digits after a word like "Player" or "Slot": "Player #1" is a place in a list, "part #1155" is a ticket), commit type, commit or Markdown, no source file's name
  by the endings the check lists (a player's own `.wad` or `.exe` may be named), and no link: anything with
  `://` or `www.`, a site ending in com, org, net, io, dev or gg, or a lower case name with a dot and a path ("Dr.Mario/Luigi" is a pair of names). `_word_` is Markdown, after any mark that is no letter, digit or `_` ("(_word_)"). Nor what is
  private (`tools/release-private.mjs`): a token, a home folder on Linux, macOS or Windows whatever the case of
  its name, a mounted drive's or a drive letter's path, an IPv4 or IPv6 address (one straight after a colon, "ip:fe80::1", too; a four-number version after "v", "Version", "build" or "release" is a version only when its first number is under 10 and the others under 100: "Version 10.0.0.1" and "release 192.168.1.20" are addresses), a machine's name (`.lan`,
  `.local`), or `name@host`. `mabel.local` and version numbers (`sdk@0.8.0`) are neither. Marks that show
  nothing are dropped before any of it is looked for. A line over 2,000 characters (a bullet with its indented continuation lines counts as one) is refused: "a line too long to check", with no pattern run on it, so a hostile one sets no work.
  **Can't be caught:** an IPv6 address with no digit that has fewer than three groups and fewer than two of three letters or more ("a::b", "ab::cd": code reads like that), and a version written as four small numbers right after "Version" (it reads as a version, not an address).
- **RELPAGE-06** When a game's `mapsSince` moved, "Do this first" says "maps" and names the game (a plugin's
  one game needs no name), each in full. A game the last release didn't have asks for nothing, even when the
  release command is told its maps changed: nobody has built them.
- **RELPAGE-27** "Do this first" asks for a game's maps ("map" or "maps") only where they moved since the last release
  players got (its `mapsSince` differs from that release's, in the manifest the release is made at or set by
  `--maps-changed`; a failed release's moves count, RELPAGE-13), or where the game is new in the release. The refusal
  names the game, the release it counts from and the version, and says to move `mapsSince` or take the game out of the
  line. It is `mapsSinceProblems`, one line in `notesProblems`; the core has no `mapsSince`, so it is asked nothing.
  The other direction (maps moved, not named) is RELPAGE-06. Why: #1679, notes could ask for maps Mabel itself never asks for.
- **RELPAGE-07** A release in which nobody notices anything says "Nothing you'll notice: <why>", in place of
  every heading.
- **RELPAGE-08** The page: its title is "<the plugin's name> <version>: <what's new>"; then what to do first,
  in bold, only when there is something; the games by name, alphabetically, with their bullets; and, folded, the
  subjects of the commits since the last release with the link that compares the two. In all of it HTML and
  Markdown show as they were written (a bullet of a bullet, `:word:` and `$` too), an `@name` calls nobody, and a
  subject naming anything private (RELPAGE-05) is replaced by a line saying so. A log too long for GitHub (125,000 characters) is cut,
  saying how many changes are left.
- **RELPAGE-09** `gather` writes the changed games, those whose maps have to be built again, and each commit's
  subject, body and files into a new file, never over one, with lines naming anything private left out, and prints a prompt for the drafting model with the
  rules one a line: only what the log says, no judgement words, no story secrets, what the player notices and
  not how, nothing about what did not change, and careful counting. `--maps-changed <game id>`, for `gather` and
  `check`, says before the release commit whose maps it will say changed. An option a command doesn't use is
  refused, as is an id that is no game's.
- **RELPAGE-10** The core's headings are areas of the app, from `release-notes/areas.json`, each with the
  folders that ask for it when they change. A change elsewhere in what ships (`packages/` and `deploy/`, less the
  developer tools and the plugin template) may be named under "Everywhere in Mabel", and never must be; with no
  such change that heading is refused.
- **RELPAGE-11** The core's `v*` tag message is `release-page.mjs tag-message <version>`: the same words as
  plain text, at most 4,000 characters, without the log (UPDATES-05, 19). The release is refused when the tag
  says anything else, and the job that holds the key signs neither manifest unless its notes are those words,
  read from its own checkout.
- **RELPAGE-12** In the core's `.github/workflows/release.yml`, and every plugin repo's (the sdk template's), a
  job of its own makes the page before any other runs: a checkout and the repo's own tool, a token that only
  reads, nothing installed. (`koffi-release.yml` releases a build dependency, not something a player reads
  about: it has no such page.) The publish job checks nothing out and runs nothing of the repo's: it hands `gh` the title and the page
  from files, so nothing in them reaches a shell as code. The core's rehearsal (UPDATES-28) makes a page too:
  from the next release's own notes once they and its version are in, with stand-in words until then.
- **RELPAGE-13** A tag whose release failed reached nobody, so its changes, and the maps it asked for, belong to
  the next release that players get. Such tags are listed in the repo's `release-notes/never-released.json`, each
  with why (`{ "v2.4.0": "…" }`), and counting passes over them; it is read as committed, which is what the release's own run sees. A name
  that is no `vX.Y.Z`, names no tag of the repo, or has an empty reason, is refused. A tag the list names that was deleted on origin stays refused (nothing is left to skip: remove the entry), and `release-page.mjs check-listed-tags` says so before the release, which `yarn release-plugins` runs (RELPLUG-10) with the same gh login its pull and push use (`--git-config`), and with no prompt; a key of the list that is no `vX.Y.Z` is refused before any is asked of origin; the release run's own checkout would refuse it after the tag was pushed. `check` says which tag it counts from, and prints
  every "Left out" line, so whoever releases sees what the page won't say, and `yarn release-plugins` prints those lines, and names `never-released.json` when a check or the release run fails.
- **RELPAGE-14** A plugin whose zip would hold no licence is refused before the tag: its repo has no `LICENSE`, or its
  sdk is from before 0.52.0, the first whose build copies it in. The core refuses to pin such a zip (LICENCE-05), when
  the release is already public. _(2026-12-30: TimeSplitters 2 0.4.14)_
- **RELPAGE-15** The core's page, and no plugin's, starts with how to install it, under "Install", and has the rest
  under "What's new". For Windows: a red button, a picture that links to that very release's
  `Mabel-<version>-Setup.exe`, and one line on what to press when Windows says "unknown publisher". For Linux: the
  README's line with that release's version, in a code block, which GitHub gives its copy button. The picture
  (`docs/pictures/download-windows.png`) names no version or size, is linked at the release's own tag, so it can't
  change later, and a release whose commit lacks it is refused. The tag's message (RELPAGE-11) has none of this.
  _(the maintainer, 2026-12-31: an actual button for the exe; "split it by 'install' and 'whats new'")_
- **RELPAGE-16** The core's `node tools/release-print.mjs <version>` prints the page of a release already out, read at its tag, for
  putting on GitHub by hand; it changes nothing itself. Its links have the
  project's own name, whatever the clone's origin says. A release from before the picture links it at the commit that
  brought it in. A version with no tag, or one never released (RELPAGE-13), is refused.
- **RELPAGE-17** A plugin repo's `yarn run check` ends by naming each `*.disc.test.ts` and `*.cart.test.ts` file whose tests all
  skipped, and the names of the variables it wanted (never a value): a skipped test still exits 0, and 1 passed with 59
  skipped read as a pass (#1390, 2027-01-01). It also leaves `.gated-tests.json` (git-ignored): per game, how many gated tests
  passed and skipped, and the tree they ran on. The record holds no path, no disc file name and no machine's name
  (`tools/gated-tests.mjs`).
- **RELPAGE-18** `release-page.mjs check` asks, for each game with a heading in the notes that has gated tests at the
  released commit, for that record: none, one from another tree than the release's, or one with no test passed, stops the
  release and names the game. A game with no gated tests, or no heading, asks for nothing, and neither does the core. The tag
  message and the page ask nothing (the release run has no disc).
- **RELPAGE-19** A gated test file is told by what it does, not by its name: a `plugin/<game>/*.test.ts` whose source has
  `skipIf`, `runIf` or a `? describe :` (`machine-paths`, `env-example` and `assets.sandbox` gate on something else). `yarn run check`
  names every gated file with a skipped test, and its counts, and RELPAGE-18 refuses a game with any skipped one (1 passed and
  59 skipped included), unless the notes carry "Not run: <game id>: <why>", which stays off the page as "Left out" does and
  excuses the skips, never a missing record. `node tools/gated-tests.mjs run --only-gated` runs the gated files alone, on the
  machine that has the discs, and writes the record for the tree it ran on; the refusal names that command (#1390, 2027-01-01).
- **RELPAGE-20** The record is kept game by game. A run with a failing test still exits with its failure, and records the other
  games as they went; the failed one is recorded as failed with no test passed, so a release that names it is refused, with a
  "Not run" line or without. A gated file that couldn't be loaded counts as failed, and so does one that never ran, whatever the
  run's exit status was: the run then exits with a failure and names the file. A run with an error outside every test (one thrown
  after its test ended, a worker that died) records nothing and says so, whatever else failed, for that error could touch any
  game; so does one that failed with no file to say why (#1433, 2027-01-01: one failure cost eight games their record).
- **RELPAGE-21** `node tools/gated-tests.mjs run --only-gated --games <id>,<id>` runs the gated files of those games alone and
  puts them in the record of the same tree, beside the games already in it; a record of another tree is dropped whole. When a
  file changes while the tests run, they vouch for no tree: nothing is recorded, and the run says so in one line. A run with
  `--only-gated`, which is there to record, then exits with a failure; a plain one keeps the tests' own exit status, for people
  work on files a commit doesn't name while its check runs. The report that ends the check then says that no run vouches for the
  files as they are, and never shows an older run's skips or another tree's counts as this one's. A
  name with no gated tests is refused before anything runs, naming the games that have some, and so is `--games` without
  `--only-gated`. A game the record lacks is refused by name, with a "Not run" line or without, and the refusal gives the command
  that runs it (#1433: two games take 9 minutes, all eight 28).
- **RELPAGE-22** On one tree, a run that skips more of a game's tests than the record does leaves that game as it was, so a
  plain `yarn run check` with no disc set can't spoil a good record. A failure always replaces what was there, and only a run of
  that game with no failure and no skip replaces a failure, so skips can't hide one behind a "Not run" line (ruled by the lead,
  2027-01-01). The line that says a failure was kept gives the way out for tests that always skip: supply their files, or delete
  the record and run again. The record is read again just before it is written, so a failure another run recorded meanwhile
  isn't lost. It is written whole or not at all. One that can't be read is named before the tests start, and counts as
  none (#1433).
- **RELPAGE-23** The names a skipped file wanted are read from `findLocalEnv('X')` as from `env.X`, `env['X']` and
  `requireLocalEnv('X')` (#1433: every line of a repo that reads its settings so said "names no variable it wanted").
- **RELPAGE-24** `run --only-gated`, and the report that ends `yarn run check`, print one line for each game in the record: how
  many of its gated tests passed, skipped and failed. The run says so of a game whose counts are an earlier run's (RELPAGE-22, #1433).
- **RELPAGE-25** The tree of a record, and the release's it is held to, leave out `release-notes/` and only that folder, so a "Not
  run" line can be written after the run it speaks of. That is safe because the record speaks for the disc and cartridge tests
  alone, and none of them reads the folder: a gated file that names `release-notes` is refused, by the run and by the check of a
  release. The limit: a gated file that reads the folder through a helper it imports isn't seen. Two checks of the whole repo do read it (the old name, the gaming PC's address); no record holds them, and the full
  check runs both on the exact tree before every commit (#1433; decided by the lead, 2027-01-01).
- **RELPAGE-26** Once `release-notes/<version>.md` is there for the version a plugin's `package.json` names, and that version
  has no tag, `yarn run check` holds the notes to what changed since the last release, as `check` does, but for the record of the
  disc tests: it is the first step (`release-fit.mjs`), and reads the files on disk, committed or not. `check-and-commit`
  asks the same of the very commit it is about to make, before its check, with `--remote` too: the gaming PC is sent no
  tag, so a check there says it can't compare. Nothing is asked with no notes yet, once the version is tagged, in a history
  that doesn't hold an earlier release, or of a repo that is no plugin (the core's rehearsal reads its own notes, UPDATES-28). Why: on
  2027-01-01 two door fixes went in after GameCube 0.18.0's notes and touched two shared files the notes didn't name. It
  was found only after the 53 minutes of disc tests, and the release's commit had to be made again.
