# Dependency freshness

#226: a dependency's new release is installable only after a week, and a nightly check lists the
direct dependencies whose newer version has been out longer than that. Why: a hijacked release is
usually noticed within days, so a week's wait keeps most of them out; the nightly list keeps the
wait from turning into never updating.

- **FRESH-01** A plugin scaffolded by `gameslate-plugin init` carries the same install age gate
  as the core (its `.yarnrc.yml`, from the template's `yarnrc.yml`).
- **FRESH-02** `.yarnrc.yml`, in the core and in the plugin template, sets `npmMinimalAgeGate:
  10080` (minutes: 7 days). The template's `npmPreapprovedPackages` is exactly `['@gameslate/sdk']`:
  a new plugin asks for the sdk version just published, which the gate would refuse, and plugin
  repos take a new sdk within hours of its release (#226's empty list is amended for the sdk by the
  maintainer's yes, 2026-12-23). The core's is `[]`, or holds only exact `<package>@<version>`
  entries (never a bare name or a pattern, which would let every later version in): the way for an
  urgent security fix younger than 7 days (`audit-deps/SKILL.md`), put in with its reason in the
  commit and taken out a week later. An exact entry lets that version in and no other. The template
  changes nothing else: a plugin repo keeps Plug'n'Play, its default. The comments in both files
  say what the gate does: it acts when yarn chooses a version, not on a lockfile (FRESH-17).
- **FRESH-03** The check lists a direct dependency whose newest newer version was published at
  least 7 days ago, with its workspace, the locked and the newer version, the version's age in
  days and whether the change is a patch, a minor or a major. When that is a new major it also
  lists the newest old-enough version in the locked major, so a major never hides the update
  that can be taken today.
- **FRESH-04** A newer version under 7 days old is not listed (it can't be installed yet); an
  older newer version of the same package still is.
- **FRESH-05** A major change is marked as one (breaking), and a prerelease is never offered. Nor
  is a version the registry no longer lists (its date stays in `time` after an unpublish) or one
  above the `latest` tag.
- **FRESH-06** When the registry's data is missing for any dependency the result is
  `unreachable`, never an empty list: an outage is not "up to date". Data without the locked
  version in `time`, or without versions or a `latest` tag, is missing (an empty answer is not
  "up to date" either).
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
  rolling issue is left as it was; a night the check runs again closes it. That run is red, as
  the audit workflow's is (a third job reads the check step's outcome): an outage is never a
  green run. The listing of open issues and the plan run after a failed setup or check, so the issue is still
  opened; when the listing itself fails there is nothing for the plan to read and the run is red
  with no issue. The check step is cut off after 15 minutes, before its job's 20.
- **FRESH-13** Only issues written by the Actions bot count as the workflow's own, and the bot
  is the author `app/github-actions` as `gh` prints it: the bare login `github-actions` is a
  person's account. A stranger's issue with the same title is never edited or closed, and the
  write job checks the target's author and title again before it edits or closes. Only open
  issues are listed, in the check job and in the write job. The plan refuses an issue list that
  reached the listing limit instead of reading a cut one.
- **FRESH-14** Text that came from outside (the registry's or an error's) goes in a fenced block
  longer than any backtick run in it; a package or workspace name that isn't a valid npm name is
  refused, not cleaned up.
- **FRESH-15** A night with nothing to change writes an empty plan and succeeds. A failed
  Corepack step, a failed check or a result that can't be read is the "couldn't run" outcome: the
  plan scripts import only Node built-ins and run whatever came before.
- **FRESH-16** The write job carries out at most 5 actions, cuts a title to 200 characters, looks
  for the bot's open issue of that title before it creates one, and carries on past a failing
  `gh` call. It always succeeds and reports `failed`; a third job turns that into the red run, so
  "Re-run failed jobs" repeats no write. An issue closed since the plan was made (a re-run after
  the close) is left alone and is not a failure.
- **FRESH-17** Against real yarn (4.14.1) and a registry of our own: a version under 7 days old
  is refused (`quarantined`) in the core's and the template's settings, and the older version in
  the range installs (the template's exemption for `@gameslate/sdk` lets that package's young version in); an exact `<package>@<version>` entry lets that version in and no other. The
  gate acts when a version is chosen: a lockfile that already holds a young version installs
  (`--immutable` included), so the lockfile's content is for review and the audit, not the gate.
- **FRESH-18** `check` run as a process with a fake `yarn`: answers give the list and exit 0; a
  failed lookup, output that is not JSON or an empty answer is `unreachable` and exit 3; the
  first failed lookup ends the check (no more lookups); a lookup that hangs is killed after a
  minute (`GAMESLATE_FRESHNESS_TIMEOUT_MS` shortens it for the test).

An issue the maintainer closes by hand is opened again by the next night that lists something
(the workflow only ever sees open issues). Decided here as intended: close it by fixing what it
lists, or by deleting the workflow.

Left out of #226, and not built here: the README badge the issue asked for, and the same workflow
in the plugin template (a plugin repo gets the age gate, not the nightly list). A dependency
locked to a prerelease makes the check say it couldn't run, naming the dependency (the issue's
reason), instead of skipping it.
