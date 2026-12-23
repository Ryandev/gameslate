# placeholders

A check that fails on a placeholder left in a doc (#270): `tests/placeholder-scan.test.ts`, run by
`yarn test` and so by `yarn check`. Why: on 2026-12-23 `docs/remote-check.md` went into `main`
with a literal `TIMINGS` where the measured timings belonged, and nothing failed; `yarn check`
reads code, specs and traces, not whether a doc still holds a placeholder.

It reads `docs/`, `.claude/rules/`, `CLAUDE.md` and the plugin skills
(`packages/sdk/template/claude/skills`), the tracked files and the new ones git doesn't ignore.

- **PLACEHOLDER-01** A line fails the check when it holds `TIMINGS`, `TBD`, `TODO`, `FIXME` or
  `XXX`, is an all-caps word on its own (`TIMINGS`, `- FIXME`), or holds an all-caps word in
  angle brackets (`<TBD>`), in a file the commit adds as well as one it changes. Every match on
  a line counts. A word in Markdown emphasis (`_TBD_`, `*TODO*`) counts; `TBD_ONE` is a name and
  doesn't. A lone word counts bare, in bold or italics (`**PENDING**`), as a numbered item
  (`1. PENDING`) and as a checkbox (`- [ ] PENDING`). A lone word inside a code span is a mention
  and is not looked for. Lower case (`todo`, `<id>`, `<sha7>`) is a word, not a placeholder.
- **PLACEHOLDER-02** The usage placeholders the docs use on purpose (`<SERIAL>`, `<GAME>`,
  `<NNN>` and their kind, listed in the test) pass, and so does a placeholder word a named file
  allows for a reason written beside it (the rule that quotes `// TODO`, the skill that
  describes the guide scaffold's `'TODO'` text, this spec). Another such word in the same file still fails.
- **PLACEHOLDER-03** None of the scanned files holds a placeholder that isn't allowed. The first
  run (2026-12-23) listed 28 lines: 24 usage placeholders in angle brackets, 3 `TODO` mentions
  that are the subject of their sentence, 1 line of a cheat file in a code block; none was an
  unfilled placeholder, the `TIMINGS` one having been filled by `ff3a3e7d`.
