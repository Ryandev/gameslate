# release-plugins

`yarn release-plugins --summary "<note>" <id>="<release note>"...` (`tools/release-plugins.mjs`)
releases plugin repos and pins them. It checks its arguments, then re-runs itself under
`wait-for-quiet`, so a bad argument never sits in the queue of other agents' checks.

- **RELPLUG-01** A plugin id that `plugins.lock.json` doesn't hold is refused before the tool waits
  for a quiet machine, naming the lock's ids (and the lock's id for a repo's name, as
  `timesplitters-2` for `gameslate-timesplitters2`). Why: on 2026-12-22 a run with `timesplitters2=…`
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
  nothing (#708).
- **RELPLUG-05** `changed` sets that game's `mapsSince` to the new version in
  `plugin/manifest.json`, in the release commit; `same` leaves it, and is refused for a game
  whose `mapsSince` is missing, since the maps' last change is then unsaid. _(#708)_
