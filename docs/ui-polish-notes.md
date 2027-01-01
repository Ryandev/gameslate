# UI polish and showcase: notes

Status: notes for the maintainer, 2026-12-07; rough edges 1 and 3-7 fixed on 2026-12-08 (the
maintainer: "get these improvements in"), 2 explained below, 6 waits on the idtech1 pack. Written from the
`ui:demo` screenshots of 2026-12-07 21:21 (`.harness/demo-*.png`, phone width 720 px) and a
read of `docs/adoption-and-showcase.md` against the repo.

## Rough edges seen in `ui:demo`

Each can be reproduced with `yarn build && yarn ui:demo`; the screenshot named shows it.

1. **Map labels collide** (`demo-doom-map.png`, E1M1). Two "Secret" labels overlap near the
   middle, the "Player Start" label sits under the player arrow, and the black monster-count
   badges ("3", "4", "5") cover the secret pins next to them. A collision pass on pin labels
   (hide or nudge a label that overlaps another label or the player) would fix most of it.
   **Fixed** (a25d844): `packages/web/src/map/map-labels.ts` places each shown label on the first free
   side (right, left, below, above) clear of other labels, pins, bubbles and the player, else
   hides it until a tap, hover or closer zoom; `clearOfPins` (`map/map-clusters.ts`) moves a count
   bubble off a secret or key pin. `ui:demo` now fails on overlapping labels
   (`checkLabelCollisions`). On E1M1 the "Player Start" label is hidden while the player stands on
   it at the map's left edge (no side is free).
2. **The map doesn't fill the screen** (`demo-doom-map.png`). The level sits in the middle third,
   with empty space above and below; on a tall phone a first fit to the level's bounds would
   show it larger.
   **Not changed: the map already fits the level's bounds.** E1M1's floorplan viewBox
   (1000×868) is the level's own extent, and zoom 1 fits it to the stage width. The empty bands
   are the aspect mismatch of a landscape level on a portrait phone: showing it larger means
   cropping its sides at first sight (a "cover" fit the player pans) or turning the map so north
   isn't up. Either is a choice for the maintainer, not a fix.
   **Decided** (the maintainer, 2026-12-29): neither: the whole level opens clear of the buttons and
   can be dragged (MAP-583).
3. **Mask names are clipped** (`demo-2ship2harkinian-inventory.png`). "Postman" and "Captain"
   show as "Postma", "Captai": the grid's cells are narrower than the monospace names. Wrap them,
   or use the sans face the panel titles use.
   **Fixed** (a25d844): the slot grid's name fallback uses the sans face, reaching into the
   slot's padding, and breaks a word rather than clipping it. All 24 mask names now fit whole at
   360 px.
4. **The trade-sequence card is laid out wrong** (`demo-ship-of-harkinian-side.png`, Missions,
   Side Quests, "Biggoron Trade Sequence"). Its one step ("1. Pocket Egg: Hatch it") is pushed
   into a narrow column on the right with a large blank area to its left.
   **Fixed** (a25d844): `.mission-steps` had no style, so the list became a third flex column; it
   now takes a full-width row under the title, done steps struck through. (Today's pack shows all
   eleven steps, four done, not just the one the note saw.)
5. **The header jumps between tabs** (`demo-ship-of-harkinian-ref.png`). The filter button beside
   the cog is there on Map, Inventory and Missions and gone on Ref, so the tab bar's right edge
   moves when switching.
   **Fixed** (a25d844): the top bar keeps the options slot (empty) on a panel without options, so
   the tabs and the cog stay put (`ShellChrome.test.tsx`).
6. **Doom's stat line is shorthand** (`demo-doom-map.png`). "K 3/24 · I 1/12 · S 0/4" is the
   automap's own abbreviation; a newcomer reads it as noise. Spell out "Kills", "Items",
   "Secrets" where the width allows.
   **Core side fixed, pack side open.** The text is the idtech1 pack's own `ui.statusStrip`
   (`mabelguide-idtech1/src/pack.ts`, `detail: "K … · I … · S …"`), so the core can't spell it out.
   The contract gained `StatusStripView.detailShort` (a25d844): a pack sends `detail` spelled out
   and `detailShort` as the shorthand, and the strip shows the shorthand only when it's under
   440 px wide (a container query). Left to do in the idtech1 repo, once an sdk with
   `detailShort` is published: `detail: "Kills 3/24 · Items 1/12 · Secrets 0/4"`,
   `detailShort: "K 3/24 · I 1/12 · S 0/4"`.
7. **An empty value is a dash** (`demo-2ship2harkinian-inventory.png`, "Bomb Bag —"). It
   doesn't say whether the bag is missing or the value isn't read (`fail-loud.md`: unknown is
   not false). Say "none" or "not tracked".
   **Fixed in the core, one pack-side change left.** This dash is pack data: the Zelda packs map
   tier 0 to `'—'` (`mabelguide-shipofharkinian`, `2ship2harkinian/catalogue.ts` and
   `ship-of-harkinian/catalogue/items.ts`, Quiver, Bomb Bag and OoT's Seed Bag `display`), and the
   state does say tier 0, so the honest word is "None": change those `'0'` entries there. The
   core's own dashes are gone (a25d844): an unread counter card says "Not tracked" (it showed
   `—`), and a counter-row `held` cell that isn't held says "No" (`HELD_TEXT` in
   `packages/sdk/src/status.ts`, was `—`). After review, a value the pack's own format can't show (a
   duration that isn't whole milliseconds, a percent of a negative max) reads "Pack error" with
   the reason, not "Not tracked" (`readCounterView`, sdk 0.3.38).

## Selling Mabel: what the showcase doc assumes and what's there

`docs/adoption-and-showcase.md` (2026-12-06) is the plan. Checked against the repo tonight:

| The plan's step | State in the repo |
|---|---|
| Static demo (`VITE_STATIC_DEMO`, a `DemoTransport`) | Not started: no such code in `packages/web` or `tools/`. `tools/demo-session.mjs` and the licence-clean fixtures (`tools/fixtures/doom-freedoom`, `zelda-demo`) it would replay exist. |
| GitHub Pages workflow | Not started: `.github/workflows` has only `ci.yml` and `release.yml`. |
| README screenshots and a demo link | None: the README has no image. The `ui:demo` screenshots above are ready-made candidates once items 1, 3 and 4 are fixed. |
| One-line installer | Not started: the README's install is still the five manual steps (and says Node 22, while the repo develops on Node 24). |
| `mabel enable` (wrap Steam shortcuts) | Not started. |
| Wake-lock field test | Not recorded anywhere. |

Suggested first steps, smallest first: ~~fix rough edges 1, 3 and 4~~ (done 2026-12-08); put three `ui:demo` screenshots (Doom map, OoT missions, MM inventory) at the top of
the README; then the static demo, which the Pages site needs.

## Questions for the maintainer

- Do the rough edges above match what you see on the tablet, or are some phone-width only?
- Is the static demo (the showcase doc's Phase 1) the next thing to build after the refactor, or
  before it?

**The `.local` offer toast over the header's tabs. Decided (the maintainer, 2026-12-08): it stays
where it is.** Opened by IP, the app offers its `.local` name in a toast at the top
(`HostSwitchToast.tsx`) that covers the middle tabs. It is meant to be dismissed or resolved
(× or Check), not to persist, so covering the tabs until then is accepted. Checks that open the
app by IP dismiss it first, as a player would (`dismissHostSwitch`, `tools/ui-check.mjs`).
Confirmed (the maintainer, 2026-12-19): "i was happy it hid every tab/row."
**Moved 2026-12-28 (the lead, #978): the offer is no longer made inside the app, only on the
unpaired page (PAIRING-100), so nothing covers the tabs.** Since 2026-12-31 (the maintainer, #1349) it
is no toast: the page looks for the name by itself and recommends it above the code.
