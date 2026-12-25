# Ref as a living game manual: the contract (#540)

A pack lists the sections of its Ref manual and their order; each is a layout kind the core knows
how to draw, so the core holds no game's names. The content stays in the catalogue's Reference
sections (a manual section names one by `ref`). This file holds the sdk's half: what a catalogue
may say (`manual`, `area`) and the checks. The pages are the web's (the italic criteria). A
plugin that uses `manual` or `area` sets `minSdk` to the sdk that ships this change (SETTINGS-65):
the schemas are strict, so an older core refuses the whole pack.

- **REFMAN-01** `manual` is optional on a catalogue. A catalogue without it parses and checks as
  before and Ref is drawn as today (stacked sections). `manual` takes `logo` (optional) and
  `sections` (1 to 12); any other key is refused.
- **REFMAN-02** A section has `id`, `title` (1 to 24 characters: the bar's label), `kind`, and
  optionally `when` and `totals`. A section is one of the kinds `story`, `people`, `controls`,
  `onScreen`, `items`, `moves`, `bestiary`, `obstacles`; another kind or a key its kind does not
  take is refused. More than 12 sections is refused.
- **REFMAN-03** The bar lists sections in the order the pack gives them; the check reads the
  pack's order, none is sorted.
- **REFMAN-04** A section with nothing shown is not listed: its Reference section has no entry
  shown now (an entry's `when` unmet, the Reference section's `when` unmet), a `bestiary` has no
  actor, or its own `when` is unmet. A section with only held-back ("?") entries is listed.
  `listedManualSections` says which; with no `manual` it lists none.
- **REFMAN-05** A section id is used once in a manual: a second use is a problem naming it.
- **REFMAN-06** A kind that takes `ref` names a Reference section of the catalogue; an unknown one
  is a problem naming the section and the id. `bestiary`'s `ref` is the id of
  `actorNotes.reference` (the enemy grid, #533) and nothing else.
- **REFMAN-07** `story` takes `soFar` too: a second Reference section, "The story so far", its
  entries gated by their `when` so it grows with the save; named like `ref`. At most one `story`
  section in a manual.
- **REFMAN-08** `controls` needs a pad: every entry of its Reference section has one (its own, its
  section's) or the manual section's `pad` names one. The rows' own checks are PADREF's.
- **REFMAN-09** Each kind needs of its entries: `moves` a `sequence` (the arrows); `obstacles`
  `needs` (item ids) or `needsText`; `controls` a pad (REFMAN-08). A problem names the section and
  the entry. `people` and `items` need no picture: an entry with none (the Ferryman has no portrait
  in the game) is accepted and drawn without one.
- **REFMAN-10** `onScreen` takes `picture` (the pack's own drawing, by asset id) and `callouts`
  (1 to 12): each `label` (1 to 40 characters), `text`, `at` (`[x, y]`, each 0 to 1 from the
  picture's top left) and optionally `icon`. A callout's number is its place in the list, never
  written and never painted into the picture: the core draws it at `at`. An `at` outside the
  picture, or two callouts less than 0.05 apart (one spot), is refused; a section with none, or 13,
  is refused. It takes no `ref`.
- _REFMAN-11 (not built, web) Obstacles: an entry is "Open to you" when its `done` holds, else
  when every item in its `needs` is owned. `needs` means all of them, so an obstacle with another
  way past (mist, or a bat) uses `done`; one with only `needsText` never says "Open to you" by
  itself. A needed item not found yet is named only as far as the spoiler setting allows ("?" when
  hidden), as anywhere else. No new field._
- **REFMAN-12** `logo` is an icon id and optional. With it, the manual has a `story` section for it
  to open; without one it is a problem.
- **REFMAN-13** A Reference entry takes `area` (1 to 40 characters): the area it lives in, a few
  words. It is all a nudge says of a held-back entry besides its silhouette (REFMAN-15). Blank or
  longer is refused.
- **REFMAN-14** A bar label is 24 characters at most, so the bar fits a phone (a callout's label is
  40: REFMAN-10).
- _REFMAN-15 (not built, web) Spoilers follow the app's setting and the entry's `revealWhen`, as everywhere (SPOILERS-06): hidden is "?" and the entry's number; a nudge is the silhouette of its picture and its `area`; everything is the entry. The sdk adds only `area`._
- _REFMAN-16 (not built, web) Search never finds an entry that is held back, and the bestiary has no search box._
- **REFMAN-18** The manual's pictures (`logo`, an `onScreen` `picture`, a callout's `icon`) are counted
  in `iconUse(pack).manual` (keys `logo`, `<section id>`, `<section id>/<n>`), so a pack that shows
  them says its icons come from the player's files, as for an entry's `icon`. The sdk checks no
  more of an id than it does of an entry's `icon`: whether the asset builds it is the plugin's
  test (`builtAssetProblems`).
- **REFMAN-17** `totals: 'found'` (the default) says "13 found" while things are held back and never
  how many there are; `'ofAll'` says "13 of 28". `totalsOfAll` is the sdk's answer. The line itself
  is the web's.

## Later, web: what the core draws (all not built)

- _REFMAN-20 (not built) The sub bar under the main tab bar: one entry a listed section, one page
  at a time in place of the stacked fold-outs; fixed while the page scrolls; on a phone it slides
  sideways with the current entry in view._
- _REFMAN-21 (not built) No contents page and no previous/next links; the logo, over a moon we
  draw, opens the story._
- _REFMAN-22 (not built) A manual page: a drawn frame, a heading face, a picture beside each short
  note; pale pages (the maintainer, 2026-12-25) with the bars around them dark and text 4.5:1;
  `docs/game-skins.md` and its checks get the exception._
- _REFMAN-23 (not built) `story`: the backstory, then "The story so far". `people`: portrait and a
  few lines, a late one held back. `controls`: the pad of #537. `onScreen`: the picture with the
  callouts' numbers drawn at their `at`. `items`: icon, name, what it does, on finding it. `moves`: arrows, name, once
  cast. `bestiary`: the grid of #533. `obstacles`: what each needs, "Open to you" when held._
- _REFMAN-24 (not built) Checked on a phone and an iPad, with a new save and a nearly finished
  one._
