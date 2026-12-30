# Acceptance criteria

What the maintainer and players ask of these games, as criteria with ids, each held by a test that
names it (`it('ICONS-02: …')`, or the id in a comment beside the check). `plugin/spec-trace.test.ts`
(the core's, unchanged) fails on a criterion no test names, an id no file defines, or one defined
twice. The app's shared behaviour is the core's (`docs/specs/` in the core repo); only what's
particular to these games is here.

## The rules

- **A request or report becomes a criterion first,** then a failing test, then the fix.
- **One checkable promise per criterion,** in plain words: what the player sees or can do, not how
  the code does it. Then who asked and when.
- **A criterion is a line of its own** in an area file here: `- **AREA-NN** the promise (who,
  when)`. The prefix is a capital letter, then capitals or digits (`RE4-01`); the test
  fails, by file and line, on an id it can't read, and on a file here with no criteria.
- **Name it on the test of the promise itself.** The trace sees only the id, so a criterion for
  "the coin on the Coins counter" is held by a test of which picture each counter shows (the sdk's
  `iconUse`), not by one that the coin decodes. Prove it by breaking the promise (drop the
  counter's icon), not the code under it. Why: in mabelguide-n64 six icon criteria were named on
  decoder tests, so a counter could lose its picture with every criterion still held
  (2026-12-11).
- **A criterion changes only when the one who asked changes it.** Replace its text and say when;
  retire an id by deleting it with its tests, never by reusing it.

## Areas

| File | Ids |
|---|---|
| (none yet) | add a row per area file as you add one |
