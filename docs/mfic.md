# MFIC: checks a writer can't grade themselves

**Mechanically-Falsifiable Independent Control**, adapted from Workspace3's `documentation/MFIC.md`
(decided by the maintainer, 2026-12-21). It's the reason behind several rules here. Read it when
you're choosing how to check something.

When one actor writes the code, its tests and its review, a wrong assumption made while writing
is repeated while testing and again while reviewing. All three agree, and the suite is green on
the wrong behaviour. A check is only as trustworthy as the weakest of four properties:

- **Mechanical:** the cases come from a machine or the source, not hand-picked by the author. Ours:
  a gated test sweeps every snapshot of a run, taking its expectations at test time
  (`testing.md`).
- **Falsifiable:** it fails when the work is wrong. Ours: break the code and watch the test fail
  (`testing.md`). The nightly mutation run (#178) will measure it mechanically.
- **Independent:** the verdict comes from a contract or an oracle, not the writer's own claim.
- **Control:** it can block, not only advise. Ours: `check-and-commit`, the lint caps,
  `spec-trace`, the pre-commit hook's pin and demo stamps.

## The independence ladder (strongest first)

1. **An oracle:** a source of truth that exists apart from the code under test. GameSlate's:
   - a field's offset from the decomp's own `offsetof`/`sizeof` (`memory-offsets.md`);
   - a value counts once the game's own screen shows it (the verify skill, the `evidence` lens);
   - a gated test against the player's own disc or save, never a number traced into the test;
   - a reference implementation, as with Doom's extractor run in memory and on disk (DEMO-07);
   - a real browser for what jsdom can't see: layout, the accessibility tree (#175).
2. **A blind check:** the checker never sees the writer's diff, description or tests, only the
   criteria and the code. Ours: the `blind-approver` agent on PRs (below).
3. **A different model.** It weakens shared blind spots, but it isn't independence on its own.
4. **The same model in a reviewer's role over the same diff.** That's coverage, not independence.
   Our `review-*` lenses are this rung when the session that wrote a change reviews it. They still
   catch a lot (the Ref trial's "Spirit before Shadow" reach bug, 2026-12-21), but they can't
   catch an assumption the writer and the lens share.

Prefer the highest rung that exists for the behaviour. If only rung 4 exists, say so.

## The blind pass on PRs

`/review` and the PR watch run the sighted lenses (rung 4) **and**, for a PR that names spec
criteria, `blind-approver` (rung 2):
- It reads only the criteria the PR names, from `docs/specs/` on `main` (before the change), and
  the code at the PR's head.
- It never reads the diff, the PR's text, its commits, or its tests.
- It answers per criterion: met, not met, or can't tell blind.

A "not met" the sighted review passed is the catch this exists for. It goes to the PR as a
finding and holds it for one round; still not met after round 2, it becomes a follow-up ticket
unless it's high (`.claude/rules/pull-requests.md`, decided 2026-12-23). "Can't tell blind" means
the criterion has no runnable or inspectable check, which is a hint to write one. It's a trial
from 2026-12-21: note what it catches in the PR comments, and drop it if a few weeks show nothing
the lenses missed.

Its limit: nothing stops it opening the diff but its instructions, and it's the same model. It
breaks the writer's framing, not the model's blind spots.

## Premise first

Two questions before building, where the answers are cheap (Workspace3's `premise-and-frame.md`,
cut to the two that bit here):

1. **Is each constraint you're working around still live?** Read the commit that introduced it,
   and why. A workaround often outlives its problem.
2. **Does this change make an existing check's premise stale?** A change of behaviour (an order,
   a default, what loads first) sweeps the checks that assumed the old one (CLAUDE.md). On
   2026-12-21 #163 drew the player's level first, and DEMO-37, which asserted no pictures during
   the build, kept main's Demo page red until #174.
