---
name: audit-deps
description: Run the dependency audit (known advisories and licences of every locked package), triage what it finds, and fix it or accept it honestly in audit-allowlist.json
---

# Dependency audit

`yarn audit:deps` (`tools/audit-deps.mjs`) asks the npm registry about every package in
`yarn.lock`, all workspaces, transitive ones included, and reads each package's licence. It
fails (exit 1) on:

- an advisory at or above **high** in a **production** dependency: what ships to the player (the
  daemon and web bundles; in a plugin repo, its bundle and the sdk);
- an advisory at or above **critical** in a **development-only** one (vitest, eslint, vite);
- a licence that isn't permissive (`PERMISSIVE` in the script);
- an allowlist entry that has expired (exit 1), or a malformed allowlist (exit 2).

Exit 2 also means it couldn't tell: the registry unreachable, yarn failing, output it can't read.
It never reads an outage as a pass.

Everything below a threshold is printed under "Below the threshold": not failing, still worth a
look. Why two thresholds: most dev-tool advisories are about dev servers or Windows, which this
project doesn't run, and accepting dozens of them one by one would bury the one that matters.

It runs in CI (the core's `ci.yml`; a plugin's `ci.yml` and `release.yml`) and in `yarn verify`,
not in `yarn check`: it needs the registry, and a commit must not fail because the Wi-Fi did.
Why it exists: the maintainer asked for it on 2026-12-12 ("auditing the dependencies, either a
skill or a ci halting step if it fails").

## Run it

```sh
yarn audit:deps > .harness/audit-deps.log 2>&1; echo "exit $?"
```

Read the log after the exit code, never instead of it (`testing.md`). Flags:
`--severity <level>` (production, default high), `--dev-severity <level>` (default critical),
`--allowlist <file>`. Levels: info, low, moderate, high, critical.

The raw report, for one advisory's dependency chain: `yarn npm audit --all --recursive --json`,
and `yarn why <package>` for who pulls it in.

## Triage each failing advisory

Answer these, in order, and write the answers down (the commit message or the allowlist reason):

1. **Is it production or development?** The script says. A development-only advisory reaches the
   player only if the tool's output does (a bundler that injects code would).
2. **Is the vulnerable code reachable?** Read the advisory (its URL) for the condition: a
   function, an option, a platform. Then `grep` our code and the dependent's for it. "Windows only",
   "only while the UI server listens", "only with attacker-chosen options" are common outs; check
   each against how this repo really runs it (CI is ubuntu; the PC is ChimeraOS).
3. **Who could trigger it?** For production code, follow the input: a WebSocket frame from any
   device on the Wi-Fi (`packages/daemon/src/http/ws-session.ts` parses before auth), a plugin's
   data, a registry file. Untrusted input reaching it makes it real, whatever the severity says.
4. **Can it be fixed without a major upgrade?**
   - Inside the dependent's range: `yarn up -R <package>` refreshes the lockfile to the newest
     allowed version. Run `yarn check` after.
     The install age gate (`npmMinimalAgeGate`, 7 days; `docs/specs/freshness.md`) refuses a
     version younger than that, so `yarn up -R` won't pick up a fix released this week.
   - A fix younger than 7 days, for an advisory that can't wait: add an exact
     `<package>@<fixed version>` entry to `npmPreapprovedPackages` in the root `.yarnrc.yml` (never a bare name
     or a pattern: that lets every later version in), run `yarn up -R <package>` (or `yarn up
     <package>@<fixed version>` outside the range), and put the entry's reason in the commit: the
     advisory, why it can't wait, who decided. Take the entry out a week later, when the gate
     would let the version in anyway; the lockfile keeps it. `tests/dependency-freshness.test.ts`
     accepts only exact entries. The plugin template exempts only `@gameslate/sdk` (FRESH-02).
   - Outside it: a `resolutions` entry in the root `package.json` forces a version; only when the
     fixed version is API-compatible (read its changelog), with a comment-free reason in the
     commit message.
   - A major upgrade of our own direct dependency (vitest 2 to 3, zod 3 to 4) is its own change,
     planned and tested, never folded into an audit fix.
5. **Fixed?** Re-run the audit. Remove any allowlist entry it reports as unused. An entry for an
   advisory that fell below its threshold is unused too: it accepts nothing. Read the fixed
   version from the advisory's own range (`>=7.0.0 <7.1.0` is fixed in 7.1.0), not from memory.
   On 2026-12-12 cross-spawn's three advisories went with one `yarn up -R cross-spawn` (7.0.6 to
   7.1.2) instead of an entry each.

## Accept an advisory honestly

When it can't be fixed now, add an entry to `audit-allowlist.json`:

```json
{
    "id": 1139528,
    "package": "vitest",
    "reason": "Installed 2.1.9; only while the Vitest UI or API server listens, and this project never runs `vitest --ui` or `--api`. Fixed in vitest 3.2.6, a major upgrade.",
    "by": "who decided",
    "added": "2026-12-12",
    "expires": "2027-03-12"
}
```

- `id` and `package` exactly as the audit prints them: an entry matches only both together.
- `reason` says **why it doesn't reach the player or can't be triggered**, and **what fixes it**.
  "Dev dependency" alone is not a reason; "not reachable" without saying which call is missing is
  not either.
- `by` is the person who accepted the risk. An agent writes "Claude (<branch>), for the maintainer
  to confirm" and lists the entry under "Needs you" in its report: accepting a risk is the
  maintainer's call.
- `expires` at most 180 days after `added` (the script refuses more). Shorter when a fix is near
  (a lockfile refresh: a month). An expired entry fails the audit: triage it again, then renew it
  with today's `added` or remove it.

## Licences

A production or development package under a licence outside `PERMISSIVE` fails. Copyleft
(GPL, AGPL, LGPL in a bundle) in the daemon or web bundles would undo the permission that lets a
plugin carry any licence, which can be given only for GameSlate's own code, so a new dependency with one needs the maintainer's yes before it is added, not an
allowlist entry after. A package with no licence field fails too: read its repository's LICENSE.
Accept one with a `licences` entry (`licence` as printed, `none` for a missing field; same fields
otherwise). The licence *texts* of what the bundles include are shipped by
`tools/third-party-licences.mjs`.

## Adding a dependency

Before `yarn add`: who publishes it (`yarn npm info <pkg>`: maintainers, last publish, weekly
downloads), whether it has install scripts (`yarn info <pkg> --manifest`), its licence, and
whether the job is a few lines we could write (`code-quality.md`: slim first). Run the audit
after adding it.

## In a plugin repo

The same script, kept identical to the core's by the sdk's template test; the plugin's
`audit-allowlist.json` is its own. A new scaffold carries the sdk's zod entry (zod there runs
inside the core's sandbox). Run `yarn audit:deps` before tagging a release: `release.yml` runs it
and stops the release on a failure.
