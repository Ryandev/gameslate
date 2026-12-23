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
