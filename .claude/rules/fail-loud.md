---
description: When a fallback is legitimate and when the code must throw — the expected-absent test
paths:
    - '**/*.ts'
    - '**/*.tsx'
    - '**/*.mjs'
---

# Fail loud

From Workspace3's `fail-loud.md`.

A fallback (`null`, a default, skip, swallow-and-continue) is legitimate **only when both** hold:

1. **Expected.** The absent or failed state is a designed-for, normal case.
2. **Real value source.** The fallback resolves to a genuine value, not a guess.

If either leg fails, **throw**.

| Case | Expected? | Real value? | Do |
|---|---|---|---|
| A game without a Quick Reference | yes | the panel simply isn't offered | soft |
| A pack's `pinNotes` file absent (not extracted yet) | yes | no notes; pins show their label | soft |
| A `pinNotes` file in the older shape, or invalid | no | none | banner: rebuild in the cog |
| An older launch wrapper omits a counter or flag set the plugin lists in `wrapperMayOmit` | yes (until the game is relaunched) | the daemon's own read of it | soft |
| A flag set isn't streamed yet, so status is unknown | yes | status `untracked`, **not** "missing" | soft, and say so in the UI |
| Registry JSON fails the schema | no | none | **throw** |
| Unknown build id for a memory read | no | offsets would be guesses | **throw / refuse to attach** |
| A player's value past what normal play allows (stats over 999, 1,960 rooms explored, 208%) | yes (a hacked or modded save) | the game's own memory, on a pinned build | **show it as the game holds it** |
| Missing required config (port, token file) | no | none | **throw** |

## Two traps

- **Unknown is not false.** If the data isn't there, don't render "missing" or "not collected".
  Render "not tracked". The collectibles checklist does this.
- **Catch-and-report is a throw in disguise.** If you catch an error only to log it and continue
  with fabricated state, remove the catch.

## Invent nothing

A value the game didn't give you is left out, never made up to fill the shape.

- **No stand-ins.** No first ally as the leader, no spawn point as the position, no fallback
  place, no `enemies: []` when the list wasn't read (leave it out), no label filled from a guess.
  A lookup that may miss is `find…` and returns `undefined`; one that must hit is `get…` and
  throws.
- **No clamps.** A value is shown as read, never `Math.max(1, v)`: a clamp turns a wrong address
  into a plausible number. Only a value its field can't hold at all (an index past its table, a
  NaN position) is refused, and then for that field alone (below).

Why: the gameslate-ps1 v0.3.1 review (2026-12-14) found decoders inventing a leader, a position
and an empty enemy list, and clamping counts a wrong read would have exposed.

## The game's own value

**Decided (the maintainer, 2026-12-17):** "If someone has hacked the game, we should be as
authentic to the game memory data as we can, if they have stats above 999 show it, if they have
explored 9000 rooms, just show it."

- A value the game holds is shown as the game holds it, even past what normal play allows:
  stats, counts, money, rooms, times, a percent past 100% (or past SotN's 200.6%). A range check
  on a player's value never throws, returns `null` or blanks the state.
- Wrong memory is the build id's job: the build is pinned and checked before any read, so an
  odd number on it is the game's number.
- **The exception: a value used as an index, pointer or table key** can't render past its table.
  Show the raw value for that one field ("item #312") and keep the rest of the state. Never
  blank the whole state for one field.
- Telling a menu or a load from play is the game's own phase or mode byte's job, never a range
  on a player's value.

Why: gameslate-ps1's SotN pack refused the whole state past 1,890 rooms (SOTN-06), so a shared
hacked save (stats over 999, 1,960 rooms, 208%) showed nothing at all.

## Catch blocks

Every `catch` is one of three things:

1. **Recovered**: the absent state is expected and the fallback is real (the two tests above).
   A comment starting `Recovered:` names the recovery path (`/* Recovered: no notes file yet, so
   pins show their label. */`), and a `debug` line says what failed when a reader would want to know.
2. **Reported**: the failure is not hidden, it becomes something a person sees: a 4xx/5xx answer,
   a problem the UI shows, exit code 1. A comment starting `Reported:` says where it shows
   (`/* Reported: answers 500 and logs it. */`). If the failure is logged and then carried on with
   made-up state, it is not this; it is the trap above.
3. **Not recovered**: rethrow (`throw error`, or a new error that keeps the cause).

The comment must be true of everything the `try` covers, not only of the failure you had in mind:
a catch that names "the file is missing" but also swallows a parse bug is a lie that silences the
rule. Catch the codes you mean (`ENOENT`) and rethrow the rest.

An **empty** or silent catch is none of these: it claims, without evidence, that the failure needs
no reader. When you can't decide, rethrow. Backed by `gameslate/catch-recovers` in
`tools/eslint-plugin-gameslate.mjs` (a capped warning: a catch with no `throw` of its own and no
comment starting `Recovered:` or `Reported:` inside is reported; a `throw` inside a function or a
nested `try` block made in the catch does not count). It covers `catch` clauses, not a promise's
`.catch(...)` handler.

Why: a catch with a comment that said "recovered" over a swallow that wasn't (a parse bug read as
"not our process", an unreadable build left staged) hid real failures, and the old rule took any
comment, even `// TODO`, as the reason.
