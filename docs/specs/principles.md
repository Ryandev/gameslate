# Guiding principles

`PRINCIPLES.md` at the root is the one page for players and the rule contributors and agents work
to (#318, asked for by the maintainer on 2026-12-23; the wording was left to the writer, to be
reviewed by the maintainer).

- **PRINCIPLES-01** `PRINCIPLES.md` lists thirteen principles, and each one links to what holds it
  (a written requirement, a test, or the code), or says in words that nothing does yet. Every link
  to a file in the repository points at a file that exists.
- **PRINCIPLES-02** `CLAUDE.md` names `PRINCIPLES.md` in its key rules, and
  `.claude/rules/principles.md` (a description, no `paths`, so it always applies) says a change
  that breaks a principle is refused and raised with the maintainer, never worked around, and that
  writing to a game's memory, files or saves, or sending it input, is out of the question in
  anything a player runs. The plugin template carries the same rule.
- **PRINCIPLES-03** No source file in the repository, tracked or new, can write to another
  process's memory: the scan names the Windows and Linux ways and fails on any, outside the
  developer tool `packages/drive`, which the test names with its reason.
- **PRINCIPLES-04** `review-security` and `review-ui` check a change against `PRINCIPLES.md`.
