# UI polish and showcase: notes

Status: notes for the maintainer, 2026-12-07. Nothing here is changed yet. Written from the
`ui:demo` screenshots of 2026-12-07 21:21 (`.harness/demo-*.png`, phone width 720 px) and a
read of `docs/adoption-and-showcase.md` against the repo.

## Rough edges seen in `ui:demo`

Each can be reproduced with `yarn build && yarn ui:demo`; the screenshot named shows it.

1. **Map labels collide** (`demo-doom-map.png`, E1M1). Two "Secret" labels overlap near the
   middle, the "Player Start" label sits under the player arrow, and the black monster-count
   badges ("3", "4", "5") cover the secret pins next to them. A collision pass on pin labels
   (hide or nudge a label that overlaps another label or the player) would fix most of it.
2. **The map doesn't fill the screen** (`demo-doom-map.png`). The level sits in the middle third,
   with empty space above and below; on a tall phone a first fit to the level's bounds would
   show it larger.
3. **Mask names are clipped** (`demo-2ship2harkinian-inventory.png`). "Postman" and "Captain"
   show as "Postma", "Captai": the grid's cells are narrower than the monospace names. Wrap them,
   or use the sans face the panel titles use.
4. **The trade-sequence card is laid out wrong** (`demo-ship-of-harkinian-side.png`, Missions,
   Side Quests, "Biggoron Trade Sequence"). Its one step ("1. Pocket Egg: Hatch it") is pushed
   into a narrow column on the right with a large blank area to its left.
5. **The header jumps between tabs** (`demo-ship-of-harkinian-ref.png`). The filter button beside
   the cog is there on Map, Inventory and Missions and gone on Ref, so the tab bar's right edge
   moves when switching.
6. **Doom's stat line is shorthand** (`demo-doom-map.png`). "K 3/24 · I 1/12 · S 0/4" is the
   automap's own abbreviation; a newcomer reads it as noise. Spell out "Kills", "Items",
   "Secrets" where the width allows.
7. **An empty value is a dash** (`demo-2ship2harkinian-inventory.png`, "Bomb Bag —"). It
   doesn't say whether the bag is missing or the value isn't read (`fail-loud.md`: unknown is
   not false). Say "none" or "not tracked".

## Selling GameSlate: what the showcase doc assumes and what's there

`docs/adoption-and-showcase.md` (2026-12-06) is the plan. Checked against the repo tonight:

| The plan's step | State in the repo |
|---|---|
| Static demo (`VITE_STATIC_DEMO`, a `DemoTransport`) | Not started: no such code in `packages/web` or `tools/`. `tools/demo-session.mjs` and the licence-clean fixtures (`tools/fixtures/doom-freedoom`, `zelda-demo`) it would replay exist. |
| GitHub Pages workflow | Not started: `.github/workflows` has only `ci.yml` and `release.yml`. |
| README screenshots and a demo link | None: the README has no image. The `ui:demo` screenshots above are ready-made candidates once items 1, 3 and 4 are fixed. |
| One-line installer | Not started: the README's install is still the five manual steps (and says Node 22, while the repo develops on Node 24). |
| `gameslate enable` (wrap Steam shortcuts) | Not started. |
| Wake-lock field test | Not recorded anywhere. |

Suggested first steps, smallest first: fix rough edges 1, 3 and 4 (they would show in any
screenshot); put three `ui:demo` screenshots (Doom map, OoT missions, MM inventory) at the top of
the README; then the static demo, which the Pages site needs.

## Questions for the maintainer

- Do the rough edges above match what you see on the tablet, or are some phone-width only?
- Is the static demo (the showcase doc's Phase 1) the next thing to build after the refactor, or
  before it?
