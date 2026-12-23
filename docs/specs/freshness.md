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
