# spec-trace

`tools/spec-trace.mjs` ties each criterion in `docs/specs/` to the test that names it
(`docs/specs/README.md`). Why: on 2026-12-25 `MAP-103` and later ids had three digits, and the
trace read only two, so a criterion no test named raised nothing and a test naming one was
never counted.

- **TRACE-01** An id with three or more digits (`MAP-103`), or with digits in its prefix after the first
  letter (`RE4-01`), is a criterion like any other: one no
  test names is reported untraced, a test naming it holds it, and its prefix is read the same
  as a two-digit id's.
- **TRACE-02** A list line in a spec that starts with a bold id the trace can't read (`4RE-01`, `demo-01`,
  `DEMO-1`, a colon inside the bold) fails the check, named by file, line and text. A line about a
  criterion that is defined elsewhere, and a date, are left alone. Why: every criterion of Resident Evil 2,
  Silent Hill, Final Fantasy VII and nine Nintendo 64 games (170) was passed over in silence, for the
  trace read no digit in a prefix then. _(the lead session, 2026-12-30)_
- **TRACE-03** A spec file with no criterion fails the check by name. The README holds none, and a file
  that has only promises not built yet (in italics) isn't empty. _(the lead session, 2026-12-30)_
