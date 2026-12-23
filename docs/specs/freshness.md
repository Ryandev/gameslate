# Dependency freshness

#226: a dependency's new release is installable only after a week, and a nightly check lists the
direct dependencies whose newer version has been out longer than that. Why: a hijacked release is
usually noticed within days, so a week's wait keeps most of them out; the nightly list keeps the
wait from turning into never updating.

- **FRESH-01** A plugin scaffolded by `gameslate-plugin init` carries the same install age gate
  as the core (its `.yarnrc.yml`, from the template's `yarnrc.yml`).
- **FRESH-02** `.yarnrc.yml`, in the core and in the plugin template, sets `npmMinimalAgeGate:
  10080` (minutes: 7 days) and `npmPreapprovedPackages: []`: no package is exempt.
- **FRESH-03** The check lists a direct dependency whose newest newer version was published at
  least 7 days ago, with its workspace, the locked and the newer version, the version's age in
  days and whether the change is a patch, a minor or a major.
- **FRESH-04** A newer version under 7 days old is not listed (it can't be installed yet); an
  older newer version of the same package still is.
- **FRESH-05** A major change is marked as one (breaking), and a prerelease is never offered.
- **FRESH-06** When the registry's data is missing for any dependency the result is
  `unreachable`, never an empty list: an outage is not "up to date".
- **FRESH-07** The direct dependencies of each workspace come from its `package.json`, at the
  version `yarn.lock` holds; a workspace link has no registry version and is left out.
- **FRESH-08** The nightly workflow (and by hand) reads the repository and the registry in a job
  that holds no write permission, and a second job that has no checkout and runs no yarn applies
  the issue actions, reading each issue's text from a file the first job made.
- **FRESH-09** When something is behind, one issue titled "Dependencies with updates older than
  7 days" is opened, listing each package, majors first.
- **FRESH-10** While that issue is open each night rewrites it instead of opening another.
- **FRESH-11** When nothing is listed that issue is closed; with no open one, nothing happens.
- **FRESH-12** When the check can't run (an unreachable registry, an error, no result written)
  a separate issue, "The dependency freshness check couldn't run", is opened or updated and the
  rolling issue is left as it was; a night the check runs again closes it.
- **FRESH-13** Only issues written by the Actions bot count as the workflow's own: a stranger's
  issue with the same title is never edited or closed, and the write job checks the target's
  author, title and open state again before it edits or closes. The plan refuses an issue list
  that reached the listing limit instead of reading a cut one.
- **FRESH-14** Text that came from outside (the registry's or an error's) goes in a fenced block
  longer than any backtick run in it; a package or workspace name that isn't a valid npm name is
  refused, not cleaned up.
- **FRESH-15** A night with nothing to change writes an empty plan and succeeds. A failed
  Corepack step, a failed check or a result that can't be read is the "couldn't run" outcome: the
  plan scripts import only Node built-ins and run whatever came before.
- **FRESH-16** The write job carries out at most 5 actions, cuts a title to 200 characters, looks
  for the bot's open issue of that title before it creates one, and carries on past a failing
  `gh` call. It always succeeds and reports `failed`; a third job turns that into the red run, so
  "Re-run failed jobs" repeats no write.

An issue the maintainer closes by hand is opened again by the next night that lists something
(the workflow only ever sees open issues). Decided here as intended: close it by fixing what it
lists, or by deleting the workflow.
