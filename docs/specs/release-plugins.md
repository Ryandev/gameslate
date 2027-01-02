# release-plugins

`yarn release-plugins --summary "<note>" <id>...` (`tools/release-plugins.mjs`)
releases plugin repos and pins them, each with the notes its own repo holds. It checks its arguments, then re-runs itself under
`wait-for-quiet`, so a bad argument never sits in the queue of other agents' checks.

- **RELPLUG-01** A plugin id that `plugins.lock.json` doesn't hold is refused before the tool waits
  for a quiet machine, naming the lock's ids (and the lock's id for a repo's name, as
  `timesplitters-2` for `mabelguide-timesplitters2`). Why: on 2026-12-22 a run with `timesplitters2=…`
  waited about 45 minutes behind other checks and then refused at once (#241).
- **RELPLUG-02** A `--summary` that starts with "pin " or "chore(" is refused before the wait,
  saying the summary is only the note in the brackets of the pin commit's subject. Why: on
  2026-12-23 a summary "pin n64 …" made the subject "chore(plugins): pin n64 0.159.23 (pin n64 …)"
  (#245).
- **RELPLUG-03** `--maps <id>/<game>=changed|same` says, for a game of a released plugin, whether
  its maps changed in this release. Any other word, a missing slash, or a plugin not named for
  release is refused before the tool waits. _(#708)_
- **RELPLUG-04** After a plugin is released and before it is pinned, its asset code (the
  `assets` sha256 with its WebAssembly files') is compared with the pinned release's. When it
  changed, every game of the plugin with asset code must have been declared by `--maps`, or the
  tool stops, says which games, and says the release was made but not pinned. Why: a raise nobody
  made leaves players with old maps and never says so; one nobody needed makes them rebuild for
  nothing (#708). A flag is also checked against the manifest before the release (RELPLUG-06) whether
  or not the code turns out to be the same: the new release's code is not known until it is made.
- **RELPLUG-05** `changed` sets that game's `mapsSince` to the new version in
  `plugin/manifest.json`, in the release commit; `same` leaves it, and is refused for a game
  whose `mapsSince` is missing, since the maps' last change is then unsaid. The manifest is edited in
  place, as the version is: a release's diff there is the `version` line and one `mapsSince` line
  per game said `changed`. _(#708)_
- **RELPLUG-06** Before the first plugin is released, every `--maps` is held to its plugin's
  `plugin/manifest.json` as it stands: the game is listed, `same` has a `mapsSince` to keep, and
  `changed` has a `minSdk` of 0.44.0 or later (the schema refuses the pair only once the release
  exists, which leaves an unusable release). A wrong flag for any plugin stops the run with nothing
  released. _(#708)_
- **RELPLUG-07** When a declaration turns out wrong after the release (RELPLUG-04), the tool puts
  the pin files it wrote back as they were (the lock, the index and the plugins' manifest copies),
  so no plugin of the run is left pinned, and its message says that the version stays released and
  unpinned, which files were put back, and what to do next: for a game left unsaid, release again
  with the flags it names; for a needless `changed`, put each game's `mapsSince` back in the repo's
  manifest (to what it was, named) and release again without it. _(#708)_
- **RELPLUG-08** A plugin's folder may be named for its repo's other prefix (`gameslate-<id>` or
  `mabelguide-<id>`), either way round, while the repos move one at a time. Such a folder is used
  only when its `origin` is that repo under either name; otherwise, and when there is no folder
  under either name, the run is refused before anything is released, naming what was looked for.
  A folder with the repo's own name is used first. _(the rename, 2026-12-28)_
- **RELPLUG-09** `tools/pin-plugin.mjs`, refusing an id that is a repo's name without its prefix,
  names the lock's id and that repo, whichever prefix the repo has. _(the rename, 2026-12-28)_
- **RELPLUG-10** Each release takes its notes from its own repo, `release-notes/<the next patch version>.md`
  (docs/specs/release-page.md). Every named repo is pulled, refused if its versions or its
  `never-released.json` have uncommitted changes, and its notes checked, with the maps `--maps` says
  changed, before the first plugin is released; one that doesn't fit stops the run with nothing released. The
  release commit holds the notes, its subject is their title, and their `Lessons:` line goes in its body. A
  note on the command line, as until 2026-12-30, is refused, saying where it goes.
- **RELPLUG-11** `tools/pin-plugin.mjs` takes its pins in any order, a plugin's first one included: it downloads and
  checks every release, then writes the lock, the manifest copies and the index once. One bad release and
  nothing is written. A plugin of the lock that was never pinned and isn't named stops it, by name. _(the lead session,
  2026-12-31: a new plugin had to be named first, for the index was made after each pin)_
- **RELPLUG-12** Once the releases are out, before the pins, the tool starts the website's look for newer releases on `main`
  (`site-follow.yml`, SITE-54), so the site lists them, also when a later plugin of the run failed. Where it can't, it says so, with
  the command to type, and goes on: GitHub's own timer for the look comes hours late. _(the maintainer, 2027-01-01; the look
  in place of the site's own workflow: #1469)_
- **RELPLUG-13** A plugin's first release, one the lock doesn't hold yet, is `yarn release-plugins --first
  <id>=<owner>/<repo> --summary "<note>" <id>`. It is released at the version its repo's files already
  say (0.1.0 for a new repo), not the next patch: the notes are `release-notes/<that version>.md`, and
  the release commit holds them with no change to the version lines. Before the tool waits, it refuses
  a `--first` whose repo isn't `<owner>/<name>`, one for an id that isn't released in this run, one for an
  id the lock already holds (saying to release it without `--first`), an owner or repo that is `.` or
  `..`, a folder whose `origin` isn't exactly the `<owner>/<repo>` given (the owner alone wrong
  included: only for a first release is the origin always read, since the tool pushes to it and then
  waits on the repo given), and a repo whose `plugin/manifest.json` names another id. When the version
  lines and notes are committed already (beside the scaffold, or by a run that stopped after its
  commit), it runs the repo's check, makes no commit, and goes on to the tag. An id the lock doesn't hold and `--first` doesn't name is
  refused as RELPLUG-01 says, and the refusal names `--first`. _(#1191: the first release of Twilight
  Princess, 2026-12-30, was done by hand)_
- **RELPLUG-14** `node tools/pin-plugin.mjs --first <id>=<owner>/<repo> <id>@<version>` pins a plugin
  the lock doesn't hold: its entry (id, repo, version, url, sha256) is added to the lock in id order,
  its manifest copy is the release zip's own manifest, and the index of known plugins is made with it,
  all written once after every release is checked (RELPLUG-11). A release zip with no
  `<id>/manifest.json` is refused, saying the core keeps a copy of it. A `--first` for an id the lock
  holds, or for an id not pinned in the call, is refused with nothing written.
- **RELPLUG-15** A first release is pinned through RELPLUG-14 in the same run as the others, and a stop
  after the pin (RELPLUG-07) puts the lock and index back and removes the manifest copy the run wrote,
  which had no earlier one. Once its pin is committed the tool says the line still to be written by
  hand: its repo in `CLAUDE.md`'s list of plugin repos (the README holds no list of plugins).
