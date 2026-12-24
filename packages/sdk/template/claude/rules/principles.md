---
description: PRINCIPLES.md is the promise to players; a change that breaks it is refused, never worked around
---

# Principles

> The core repo's `.claude/rules/principles.md`, word for word: the sdk's template test fails when
> they drift. `PRINCIPLES.md` and the test it names are in the core repo; a plugin runs in the
> core's sandbox, which has no way to write to a game.

Read `PRINCIPLES.md` at the repo root. It is what GameSlate promises players, and what the code,
the tests and the specs it links to hold.

- A change that breaks a principle is refused and raised with the maintainer. Never work around
  it, reword it away or narrow the check that holds it.
- Writing to a game's memory, files or saves, or sending input to a game, is out of the question in
  anything a player runs. Only developer tools (`packages/drive`) may, and
  `tests/no-memory-writes.test.ts` names them.
- A claim added to `PRINCIPLES.md` is true and links to what holds it. A promise nothing holds is
  worded as what is true, or gets a ticket.

Why: on 2026-12-23 the maintainer asked for one page that players can trust and that every agent
works to.
