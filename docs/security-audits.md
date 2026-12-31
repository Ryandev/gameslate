# Security audits

One row for each full run of the `security-audit` skill over the whole tree, newest last. A row is
added by the run that did it, in the same change as the report's fixes or tickets, with the date
the audit ran (`date`, not the date it was written up). A diff review by `/review` is not a row.

Cadence: not chosen yet. The skill says to run before a release and after a change to a boundary;
how often besides is the maintainer's to decide (#338).

| Date | Findings | Where its fixes and notes are |
|---|---|---|
| 2026-12-12 | H1-H2, L1-L9, M1-M4 | commits `a1e33c39` (H1) and `1e237009` (H2), 2026-12-12; the commits titled "security audit L…/M…", 2026-12-13 to 12-14; `docs/plugin-architecture.md` |
| 2026-12-19 | Low 1-3, Notes 1-4 | commits `f493d693`, `a1d30bcc`, `f57f2d35` |
| 2026-12-31 | Low 1, Notes 1-4 | read at `6c7734bc2`; nothing high or medium. The low one can't be used today; its fix goes in before the next signing key is made |
