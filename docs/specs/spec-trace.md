# spec-trace

`tools/spec-trace.mjs` ties each criterion in `docs/specs/` to the test that names it
(`docs/specs/README.md`). Why: on 2026-12-25 `MAP-103` and later ids had three digits, and the
trace read only two, so a criterion no test named raised nothing and a test naming one was
never counted.

- **TRACE-01** An id with three or more digits (`MAP-103`) is a criterion like any other: one no
  test names is reported untraced, a test naming it holds it, and its prefix is read the same
  as a two-digit id's.
