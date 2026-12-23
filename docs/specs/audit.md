# The nightly dependency audit

#225 (items 1, 2 and 4): `yarn audit:deps` runs in CI on a push or a pull request, so an advisory
published on a quiet week is seen only at the next commit. A nightly run turns each failing finding
into an issue, and closes it when it goes. The skill that says how to triage them is
`.claude/skills/audit-deps/SKILL.md`.

- **AUDIT-01** `yarn audit:deps --json` prints the decision (what fails, what is accepted, what is
  below the threshold, what expired) as one JSON object with the thresholds, and exits as the text
  form does; without the flag its output is the text it always was.
- **AUDIT-02** A failing advisory with no open issue opens one titled with its package and advisory
  id; the body names the severity, whether it is production or development, the dependency chain,
  the advisory's URL and the audit-deps skill's triage.
- **AUDIT-03** A finding whose issue is open and unchanged is left alone: no new issue, no edit,
  no comment. One whose details changed updates the open issue.
- **AUDIT-04** An issue whose finding the audit no longer reports is closed with a comment saying
  which: accepted in `audit-allowlist.json`, below the threshold, or no longer reported (fixed).
- **AUDIT-05** A failing licence opens an issue the same way, titled with the package and licence.
- **AUDIT-06** An allowlist entry that has expired opens its own issue, titled with the package and
  the entry's id or licence.
- **AUDIT-07** When the audit can't tell (exit 2: the registry unreachable, yarn failing, a
  malformed allowlist) one "audit couldn't run" issue is opened or updated, no other issue is
  closed, and the run is never read as a pass; the next night that can tell closes it.
- **AUDIT-08** Text the registry or yarn printed reaches an issue as plain text: no mention, markup
  or line break from it survives, and it travels to `gh` in a file, never in a shell line.
- **AUDIT-09** The workflow runs every night and by hand, no secrets, every action pinned to a
  commit, in two jobs: the first, with read access to the contents and issues, runs the audit,
  keeps its exit code and files, and writes the issue plan as files; the second, with write access
  to issues only and no checkout or repo code (`tests/workflow-pins.test.ts`), applies the plan
  with gh. The run then shows red when the audit failed or couldn't run, and when the apply failed.
- **AUDIT-10** The README's badge row has the audit workflow's badge, linking to its runs on main.
