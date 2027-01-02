# Ref as a living game manual: the contract (#540)

A pack lists the sections of its Ref manual and their order; each is a layout kind the core knows
how to draw, so the core holds no game's names. The content stays in the catalogue's Reference
sections (a manual section names one by `ref`). This file holds the sdk's half: what a catalogue
may say (`manual`, `area`) and the checks. The pages are the web's (the italic criteria). A
plugin that uses `manual` or `area` sets `minSdk` to the sdk that ships this change (SETTINGS-65):
the schemas are strict, so an older core refuses the whole pack.

- **REFMAN-01** `manual` is optional on a catalogue. A catalogue without it parses and checks as
  before and Ref is drawn as today (stacked sections). `manual` takes `logo` (optional) and `sections` (1 to 16); any other key is refused.
- **REFMAN-02** A section has `id`, `title` (1 to 24 characters: the bar's label), `kind`, and
  optionally `when`, `revealWhen` (REFMAN-46) and `totals`. A section is one of the kinds `story`, `people`, `controls`,
  `onScreen`, `items`, `moves`, `bestiary`, `obstacles`; another kind or a key its kind does not
  take is refused. More than 16 sections is refused.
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
  picture's top left; optional: a callout with none points at nothing and has no number) and optionally `icon`. A callout's number is its place among those with an `at`, never
  written and never painted into the picture: the core draws it at `at`. An `at` outside the
  picture, or two placed callouts less than 0.05 apart (one spot), is refused; a section with none, or 13,
  is refused. It takes no `ref`.
- **REFMAN-11** Obstacles: an entry is "Open to you" when its `done` holds, else
  when every item in its `needs` is owned. `needs` means all of them, so an obstacle with another
  way past (mist, or a bat) uses `done`; one with only `needsText` never says "Open to you" by
  itself. A needed item not found yet is named only as far as the spoiler setting allows ("?" when
  hidden), as anywhere else. No new field. _(#540)_
- **REFMAN-12** `logo` is an icon id and optional. With it, the manual has a `story` section;
  without one it is a problem. It is checked and no longer drawn (REFMAN-21).
- **REFMAN-13** A Reference entry takes `area` (1 to 40 characters): the area it lives in, a few
  words. It is all a nudge says of a held-back entry besides its silhouette (REFMAN-15). Blank or
  longer is refused.
- **REFMAN-14** A bar label is 24 characters at most, so the bar fits a phone (a callout's label is
  40: REFMAN-10).
- **REFMAN-15** Spoilers follow the app's setting and the entry's `revealWhen`, as everywhere (SPOILERS-06): hidden is "?" and the entry's number; a nudge is the silhouette of its picture and its `area`; everything is the entry. The sdk adds only `area`. _(#540)_
- **REFMAN-16** Search never finds an entry that is held back: the manual has no search box, and the
  bestiary has its filter chips alone. _(#540)_
- **REFMAN-18** The manual's pictures (`logo`, an `onScreen` `picture`, a callout's `icon`) are counted
  in `iconUse(pack).manual` (keys `logo`, `<section id>`, `<section id>/<n>`), so a pack that shows
  them says its icons come from the player's files, as for an entry's `icon`. The sdk checks no
  more of an id than it does of an entry's `icon`: whether the asset builds it is the plugin's
  test (`builtAssetProblems`).
- **REFMAN-17** `totals: 'found'` (the default) says "13 found" while things are held back and never
  how many there are; `'ofAll'` says "13 of 28". `totalsOfAll` is the sdk's answer. The line itself
  is the web's.

## Web: what the core draws (#540, the first pictures: the bar, the frame, the story)

The sections whose kind the core does not draw yet (all but `story` so far) are not offered in the
bar; each kind is its own small component, registered by `kind`.

- **REFMAN-20** The sub bar sits under the main tab bar: one entry per listed section, labelled by
  its `title`, in the pack's order, and only the page of the picked one is drawn (not the stacked
  fold-outs). It stays at the top while the page scrolls; on a phone it slides sideways with the
  current entry in view. Every entry is a 44 px touch target (THEME-05).
- **REFMAN-21** The bar is its entries alone: no contents page, no previous/next links and no picture;
  it starts at its first entry, which opens the story. _(the maintainer, 2026-12-26: "Whats with the
  moon+logo icon", "why the moon icon on the ref page?"; a moon we drew under the logo was a second
  way to the story, and the logo is at the top of the page already. This retires REFMAN-37.)_
- **REFMAN-22** A manual page looks like a manual: a frame drawn by us, a heading face, pale paper
  (the maintainer, 2026-12-25), our own drawings. The pale is for the Ref tab's pages only: the
  bars around them and every other tab stay dark, and text on the paper is 4.5:1 or better.
  `docs/game-skins.md` and THEME-01 carry the exception.
- **REFMAN-23** `story`: the backstory (`ref`), then "The story so far" (`soFar`), which grows with
  the save through each entry's own `revealWhen` and `when`.
- **REFMAN-25** A pack without `manual`, or whose listed sections the core cannot yet draw, shows
  Ref as before: the stacked fold-outs, spoiler behaviour, filters and the enemy grid unchanged.
- **REFMAN-26** A section of a kind the core does not draw is not offered in the bar, and the
  bar never lists a section `listedManualSections` leaves out.

- **REFMAN-24** The pages are checked in a real browser on a phone (390 px) and an iPad (820 px),
  with a new save and a nearly finished one: nothing runs wider than the screen, the bar sticks,
  the paper's text is readable, and the held-back people of a new save show no name or picture
  (`node tools/ui-check-manual.mjs`; it draws the real panel over a made-up pack, as the demo's
  packs have no manual). _(#540)_
- **REFMAN-28** `people`: a page of the section's entries, each a card with a portrait (the entry's
  `icon`, when the player's assets have built it) and its title, summary and notes, a few lines. At
  the setting that holds an entry back (REFMAN-15) its card is the outline of its portrait (none where it has no portrait) and a "?" with the
  entry's `area` where it has one and the Reveal button that Story's held-back parts have, never its
  name, portrait or text; at the setting that hides it entirely there is no card. An entry's own `when` and `revealWhen` decide as everywhere. _(#540)_
- **REFMAN-29** `controls`: the page is the pad drawing of #537 (`PadPanel`) for the section's `ref`
  Reference section and its `pad` (or the section's own), with the moves under it as that panel
  draws them; the core draws no second pad. Which moves show follows the spoiler setting as the
  pad panel's own rule does (PADREF-07). An entry of that
  Reference section with no button (Hearts, Levels, Save rooms) is not lost: it is a folded card under the
  pad, its title shut and a tap opening what Ref's entry says (summary, notes, Where, rows); held back
  (REFMAN-15) it is a "?" card with its `area` and a Reveal, and none at the most hidden setting. _(#540)_
- **REFMAN-30** `onScreen`: the game's own display, drawn by us from the pack's data: the section's
  `picture` (the pack's drawing, when the player's assets have built it, else a plain frame of ours)
  sized by the picture's own shape (never forced to a 16:9 box, so a number sits on what it points
  at) with each placed callout's number drawn at its `at`, and under it a list of the callouts in
  order: number, label, text and its `icon` where it has one; a callout with no `at` is listed with
  no number. It is always shown at every spoiler setting. The number is the callout's place among the
  placed ones, a dark figure on a pale disc in a dark ring, so it is seen on a dark picture and on a
  pale one (3:1 disc to ring, 4.5:1 figure to disc, checked offline); nothing is copied from a printed manual or the game's art. _(#540)_
- **REFMAN-31** `items` (Relics, Weapons, Spells: one page for any entry list): the enemy grid of
  #533 (`PictureGrid`), not a list: each entry's picture with its name beneath and its number (its
  place in the section), as many to a row as fit, so sixty weapons are about a phone screen of
  pictures. A tap opens the entry under its row, as the enemy grid does, with what Ref's own entry
  says: its summary, notes, Where and Needs lines, its rows, "Ask about this" and "Show on map".
  An entry held back (REFMAN-15) is a "?" tile with its number, never its name, picture or text; its
  details are its `area` and its Reveal; at the most hidden setting it has no tile. A list in which
  most entries, those held back counted too, have no picture built is cards instead, with the same lines (Where, Needs, notes, rows). _(#540)_
- **REFMAN-32** `moves` (Spells with arrows): the same grid as `items` where an entry has a picture,
  its arrows (the one `Sequence`, so the pad's are not drawn twice) in what a tap opens; where none
  has a picture, a card each with its name, arrows, summary, notes and rows, and a "Cast" mark once its
  `item` or `done` holds. An entry held back (REFMAN-15) is a "?" and its `area`, never its name,
  arrows or text; at the most hidden setting it has no card. _(#540)_
- **REFMAN-33** `bestiary` (Enemies): the enemy grid of #533 (the actor list of `actorNotes.reference`),
  drawn under the page's own heading with no fold-out head: its tiles, its filter chips, a tap that
  opens an enemy's facts, all as that list draws them at each spoiler setting (an enemy not met
  yet is a "?" tile with no name or picture, QUEST-87). The core draws no second grid. _(#540)_
- **REFMAN-52** An Enemies page with no enemy to list, because the maps were built before the pack had
  the list, says to build them again from the cog, never a title over nothing. _(found
  on Zelda's new page over the maps every player has, 2026-12-26)_
- **REFMAN-53** A pack whose Enemies page lists what the built maps hold (`actorNotes.reference`)
  still offers that page while its maps are not built, with REFMAN-52's sentence, in the manual and
  in the old look (the old look draws the same sentence where the list would be). A list that is
  built but has nobody to show yet keeps "No enemies yet."; a game whose building is not known, or
  whose maps the PC does not build, is offered nothing. _(#1580)_
- **REFMAN-54** While the PC builds that game's maps, the page says so in the cog's own words (its
  "Building maps for <game>" line and the count under it), in place of REFMAN-52's sentence, in both
  looks. _(#1580)_
- **REFMAN-34** `obstacles` (Castle): a card each in the section's order with its name, what it is,
  what it needs (`needsText` in words, `needs` item by item, an owned one ticked) and "Open to you"
  when REFMAN-11 says so. An entry held back (REFMAN-15) is a "?" and its `area`, never its name or
  needs; at the most hidden setting it has no card. _(#540)_
- **REFMAN-35** A new page opens at its top: choosing another section in the bar scrolls the panel
  back to the top, and nothing else (a tap inside a page, a spoiler change) moves the scroll. _(#540)_
- **REFMAN-36** `controls`: on an iPad (820 px) the page is wide enough for the pad's labelled drawing
  (696 px, PADREF-29): the Controls page's side margins are small, so the labels are drawn beside
  the pad as in Ref today, and on a phone the pad is drawn narrow. _(#540)_
- **REFMAN-38** On the Controls page the button list under the pad and the picked set's switch are
  drawn in the paper's own colours, not the game page's cold grey or the accent's lavender; their
  text keeps 4.5:1. _(#540)_
- **REFMAN-39** A manual cannot lose Ref's text: every Reference section of the catalogue is named by a
  manual section (`ref`, or a story's `soFar`), and the actor list by a `bestiary`, or the catalogue
  check says which is on no page (`manualReachProblems`, run by `checkCatalogue`). In the browser,
  every title Ref shows today (an entry on the pad by its rows' names, and the enemies' names) is on
  some page of a nearly finished save (`node tools/ui-check-manual.mjs`). _(#540)_
- **REFMAN-40** No page drops text. For each kind of page, an entry with every text field of the
  schema (`ReferenceEntrySchema`: title, summary, notes, where, needsText, reward, uses, rows, and an
  obstacle's needs by name) has each of them on its page once everything is opened: Story, Characters,
  items and moves (grid and cards), Castle, and Controls (an entry with buttons has its summary,
  notes and the rest in a folded card under the pad; its button rows are the pad's). The test lists the
  schema's fields, so a new field fails until a page draws it or the test names why it does not
  (an address, a picture, a condition, arrows, a held-back entry's `area`, the pad's own rows). _(#540)_
- **REFMAN-41** A card that is about one thing has "Ask about this", asking what Ref's own entry
  asks: each card of Characters, of items and moves (opened in the grid, or as cards), and of
  Castle; not a held-back "?" card, and not Story, Controls or On screen. _(#540)_
- **REFMAN-42** A bar that scrolls says what lies off its ends: a fade at the end that has more
  sections (and at the start once it has scrolled), on an iPad as on a phone, never a bar cut clean
  at a whole word. It is judged again when the titles' font arrives, which widens the bar. _(#540)_
- **REFMAN-43** A name under a tile on a phone keeps its words whole: smaller letters (10 px), and
  smaller still, down to 7.5 px, for a name whose longest word is wider than its tile, never a cut in
  the middle of a word. Checked in the browser at 390 px over long single-word names. _(#540; the
  7.5 px 2026-12-27: a 12-letter enemy's last letter stood alone on a second line)_
- **REFMAN-44** The Enemies page is as the others are: its intro large and in italics, and the chosen
  filter chip in the paper's colours, as the Controls page's switch. _(#540)_
- **REFMAN-45** A touch target on the pages is 44 px high: Reveal, "Ask about this", and the folded
  cards of Controls, whose whole width and height answers a tap, not only the title. Checked in the
  browser at 390 and 820 px. _(#540)_
- **REFMAN-46** A manual section takes `revealWhen`, a condition, beside `when` (as a map floor does):
  until it holds the section is left out of the bar and drawn nowhere, its title too, unless the
  spoiler level shows everything. Unknown (the game's state not read) counts as unmet, as a title can
  be a spoiler. `manualSectionRevealed` says which; the web's `offeredSections` applies it. _(#540)_
- **REFMAN-47** A manual section's own `when` and `revealWhen` are read like any condition in the
  catalogue (`conditionSites`): an unknown item or counter in either is a catalogue problem naming
  the section and the key. _(#540)_
- **REFMAN-48** A note on a page is as readable as the page: 15 px in the paper's ink (the page's
  own 16 px on Story, as the paragraph above it), not the 11.5 px of Ref's stacked list. Checked in
  the browser. _(#540)_
- **REFMAN-49** A folded card on Controls says it opens: an arrow at its right that turns when it is
  open. It is decorative: the whole card still answers a tap (REFMAN-45) and the summary's name is
  the title. Checked in the browser. _(#540)_
- **REFMAN-50** "Open to you" on Castle is the tick alone on a phone, so it does not squeeze the
  title; its words are kept for a screen reader (visually hidden), and are shown beside the tick from
  601 px. Checked in the browser at 390 px. _(#540)_
- **REFMAN-51** A manual card's "Ask about this" is drawn, with the row it sits in, only while the
  chat can be asked (CHAT-13): with no AI set up a card shows no asking button and no empty row of
  buttons, and the pin row of a grid card is drawn only for an entry that has a pin. The scan of
  every asking button covers the manual's pages. Checked in the browser (`tools/ui-check-ask-hidden.mjs`).
  _(#692)_
