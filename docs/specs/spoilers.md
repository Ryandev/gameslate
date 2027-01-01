# Spoilers: one level per game

What the app draws of a game the player hasn't seen yet. One setting per game decides it for
every page, the map and the chat. Design rule 11 (`docs/game-skins.md`) holds the maintainer's
words. _(the maintainer, 2026-12-16: "perhaps we need a dropdown option here between all the
options & then we use that from settings to decide what is drawn"; "Id add one caveat and thats a
button under each question mark/item to reveal, accepting any spoilers (per item)")_

The principle: the app shows only what the player has seen; anything ahead is a count, a "?" or a
tap to reveal, never a name, picture or place, unless the level allows it.

| Level | Items, checklists | Missions, walkthrough | Map | Ref | AI chat |
|---|---|---|---|---|---|
| 1. Only what I've found | found only; the rest one "?", no total | reached quests and chapters; the next step behind Hint | pins for found things, and pins naming nothing unseen | unlocked entries only | told only what's seen |
| 2. Where to go next | "?" slots and rows, counted | the next step's directions and picture at once, the steps after it "?" cards, later chapters counted (SPOILERS-54) | a pin naming an unvisited area or an unseen thing is a "?" pin | locked entries are "?" | may say how many are left, not what |
| 3. Everything | as before 2026-12-16 | as before | as before | as before | anything |

**Default: level 2, "Where to go next".** Decided (the maintainer, 2026-12-17): level 2,
and the three screens as drawn on the 2026-12-16 sheet (the first-open question, the levels on
Items, after Reveal). Changing it is one constant, `DEFAULT_SPOILER_LEVEL` in
`packages/sdk/src/spoilers.ts`.

Words used below: a thing is **found** when its pack's condition for it holds (an item held, a row
collected, a quest reached, a step done or reached, a pin collected, a Ref entry done). It is
**unseen** at a level when that level doesn't draw it (SPOILERS-05). A **name** is a title or label
the app would otherwise draw.

## The setting

- **SPOILERS-01** Settings has a "Spoilers" section for the game being played, with one row for
  each of the three levels, all shown at once and one marked (SETTINGS-354), in order, labelled "Only what I've found", "Where to go next"
  and "Everything". It is saved per game on this device; with no game playing it sets the level a game starts at (SETTINGS-660 to 662). It replaces the three switches that did
  part of its job, which are gone: Items' "Hide items not found yet" (ITEMS-12), Missions' "Hide
  quests not reached yet" (MISSIONS-21) and Ref's "Unlocked" / "All" tabs (QUEST-03).
- **SPOILERS-02** A game with no level chosen on this device is drawn at "What's left, not what it
  is" (the default above).
- **SPOILERS-03** The first time a game is opened on a device, a pop-up asks once how much to
  show, before any page of the game is drawn behind it. It is centred over the whole app, not in
  the Map tab or any page, and dims the app behind it; it reads on an iPhone-width screen and an
  iPad. It is a dialog titled "Spoilers in <game>": the focus moves into it as it's drawn (no
  frame shows it with the focus outside) and is held there (Tab goes round its own controls; the
  app behind can't be reached). It asks with one radio button per level, in order, each row the
  level's name and one line under it, and the whole row its tap target, 44 px or more:
  - "Only what I've found": "Only what you've found or reached is named. The rest stays out of
    sight."
  - "Where to go next": "Shows where to go next. How to do it is one tap away." (SPOILERS-82)
  - "Everything": "Everything the guide knows, ahead or not."

  The level it starts at is chosen (the default, SPOILERS-02, or SPOILERS-04's). It needs an
  answer: a tap outside it and Escape do nothing. "Continue" saves the choice for that game and
  the pop-up never comes back for it. Changing the level later is Settings' job, where it is the same
  three rows (SPOILERS-01, SETTINGS-354), each with its line. Decided (the maintainer,
  2026-12-17, after trying it live): _"For the spoilers selection on load. I want it as a popup
  centralized not within the map tab. Secondly I want radio box selection not drop down. The
  button should read as 'Ok' or 'Continue' not 'Done'"_. Escape does nothing rather than keep the
  level chosen, so the only answer is one the player tapped.
  On the first run it comes after the read and build questions (FIRSTRUN-17), and waits while
  Settings, Chat or a guide is the page (FIRSTRUN-20).
- **SPOILERS-04** A device that saved the old switches starts every game at the nearest level:
  either "Hide items not found yet" or "Hide quests not reached yet" saved on → "What's left, not
  what it is"; both saved off → "Everything"; otherwise (neither saved, or one saved off alone,
  which saving any other Items option did) → the default. The walkthrough's older "Hide chapters
  still ahead" counts for nothing. The first-open pop-up
  still asks, set to that level.

## What a level draws

- **SPOILERS-05** A found thing is drawn, with its name, at every level. A thing whose state the
  game doesn't report is never counted as not found (fail-loud): it is drawn not tracked, as
  before, unless its pack's reveal (SPOILERS-06) or its name (SPOILERS-07) keeps it back. A thing
  not found is drawn at level 3; at level 2 it is drawn when its pack's reveal holds or, with no
  reveal set, when it is a quest, a chapter, a step, a Ref entry or a pin (titles), and is a "?"
  otherwise (an item, a checklist row); at level 1 it is drawn only when its pack's reveal holds,
  or it is something nobody finds (a door, a person, a rule in Ref) naming nothing unseen.
- **SPOILERS-06** A pack can say when a thing is safe to show with a condition, `revealWhen`, on
  an item, a checklist entry, a mission, a walkthrough chapter or step, a pin or pin rule, and a
  Ref entry (as before), and on Items' layouts and counters (SPOILERS-18). While it doesn't hold, or isn't read, the thing is a "?" at level 2 and
  left out at level 1; once it holds the thing is drawn at both.
- **SPOILERS-07** At levels 1 and 2, a name that names something unseen at that level (an item
  not found, a quest, chapter or Ref entry kept back, an area the player hasn't been to) makes the
  thing carrying it unseen too, whatever its pack set, unless it's found; a checklist row's place,
  which heads its group, counts as one of its names. Names match whole words, any case.
- **SPOILERS-08** Items at level 1: a slot grid draws its found slots and, when some aren't, one
  "?" after them; its count is the number found, with no total. At level 2 each slot not found is
  a "?" in its place and the count is the whole grid's ("3/12"). Gear and counters are as before.
- **SPOILERS-09** A checklist at level 1 lists its found rows and, under them, "More not found
  yet", with no number; its header and place counts are the numbers found, with no total. At
  level 2 a row not found is a "?" row under "Not found yet" at the end of the list, no name and
  no place, and every count is the whole set's. Rows not tracked stay as they are.
- **SPOILERS-10** Missions at level 1 list the quests reached or done; the rest of a section is
  counted under it ("3 more not reached yet", MISSIONS-21), never named. The walkthrough draws the
  chapters reached and counts the chapters ahead ("Still ahead: 3 more chapters", MISSIONS-16).
  At level 2 every quest is listed, the unseen ones (SPOILERS-05) as "?" rows in their place; the
  walkthrough is as SPOILERS-54 says: the next step's title and place, its directions behind Show
  how (SPOILERS-77), the steps after it "?" cards, the chapters ahead counted. At level 1 the next
  step's directions stay behind its Hint tap.
- **SPOILERS-11** Ref at level 1 draws its unlocked entries (found, or revealed by the pack, or
  with no lock and naming nothing unseen) and leaves out the rest. At level 2 a locked entry is a
  "?" in its place, in a list or a slot grid.
- **SPOILERS-12** The map at level 1 draws a pin for a found thing, and a pin that isn't for
  something to find (a door, a person) when it names nothing unseen; at level 2 it draws every
  pin it did before, an unseen one as a "?" pin with no label, no picture, no context and no
  route, whose tap offers only its Reveal. A pin in, or leading to, an area the player hasn't
  visited (its pack's `area`, on the pin or a pin rule) is unseen until the area is visited. Areas
  visited are the ones this device has seen the player in (the live state's place and the
  daemon's "entered" events), kept per game; past 2,000 the oldest are forgotten. A pin the
  player routed to keeps its "?" (SPOILERS-60). A drawn pin's links never name a pin the level keeps
  back, and "Route all" never goes through a "?" pin.
- **SPOILERS-39** A pin whose category is `stillAPlace` (MAP-62) is not something to find, though
  its game tracks it with a `collectedBy`: at level 1 a shut door is drawn when it names nothing
  unseen, as SPOILERS-12 says of a door, and opening it makes no find; a pin that waits on an objective is still a find, and a done door reads as any done pin does. _(#271)_
- **SPOILERS-30** A place seen only before play (SHELL-28: the title and its attract demos
  playing a level, boot screens, an intro movie, the file select) is not an area visited
  (SPOILERS-12), neither kept on the device nor counted as the player's own place while it shows:
  the demo's place reveals nothing. _(#86, 2026-12-19: Doom's attract demos play E1M1 and beyond
  under the title; #111, 2026-12-20)_

## Reveal

- **SPOILERS-13** At level 2, every "?" (a slot, a checklist row, a quest, a chapter, a step, a
  Ref entry, a pin) has a "Reveal" button under it (in its details when tapped, for a slot or a
  pin); pressing it draws that one thing as level 3 would, accepting the spoiler. It is remembered
  per game and thing on this device, and its name stops counting as unseen (SPOILERS-07).
- **SPOILERS-14** Settings' "Spoilers" section has "Hide revealed again", with how many are
  revealed, offered only when some are; it forgets that game's reveals.

## AI

- **SPOILERS-15** At levels 1 and 2 the facts in the chat's prompt are filtered before it is
  built, so the model is never asked to keep a secret: flags only when set; the area's objectives
  only when done or (level 2) when their names name nothing unseen, the rest counted at level 2
  and left out at level 1; every objective's status only when done, the rest counted at level 2;
  items not read are counted, not named; pins only those the map draws by name (level 2 counts
  the "?" ones); the pack's facts, curated notes and pin context left out when they name something
  unseen, and curated notes left out at level 1. A curated note's parts (1, 2, 3) are kept in order up to the
  first that names something unseen (#1422); the reply given with no AI set up and the hint on a pin's card follow the same rule. A revealed thing may be named. The prompt says
  the level in the core's words. A nudge never points at a pin the map keeps back.
- **SPOILERS-16** At levels 1 and 2 no suggested question names something unseen: one whose label
  or question does (a pack's chip, a pin's, an objective's) isn't offered, and at level 1 none
  asks about an objective not done (the prompt names none, SPOILERS-15).

## The contract

- **SPOILERS-17** A plugin can test that its always-drawn text names nothing it gates:
  `spoilerProblems(catalogue)` in `@mabelguide/sdk` lists every title or chip of a pack that names
  an item, mission, chapter, step, Ref entry or checklist entry carrying a `revealWhen`, where the
  text isn't gated the same way; the plugin template's pack test asserts the list is empty. A
  mission section's heading and its note are drawn whatever its quests gate, under the section's
  own `revealWhen` when it has one (SPOILERS-29), so they are checked too, and a quest's title is
  drawn under its section's reveal as well as its own; a collectible
  set's title is drawn under the set's own `revealWhen`, a layout's title under the layout's,
  and a chip under its `when` and its `revealWhen` (SPOILERS-26). _(mabelguide-gamecube
  `2318b9d` and mabelguide-n64 `d527f9b`, 2026-12-16: section headings weren't checked, and gated
  set and layout titles and a chip shown only in its level were false alarms)_

- **SPOILERS-18** A pack can put `revealWhen` on a counter, a collectible set and both kinds of
  Items layout (a slot grid, a row of counters). A layout or counter whose reveal doesn't hold,
  with nothing in it found (a counter above nought, a slot held), is one "?" row (a grid) or a "?"
  card (a counter) with its Reveal at level 2, and left out at level 1; a set's reveal holds the
  counter that totals it. Wind Waker's Triforce grid (0/8), Songs (0/6), Pearls (0/3) and Charts
  counters are the cases. _(mabelguide-gamecube, 2026-12-16)_
- **SPOILERS-19** A pack can hold back a pin's `context` (what a chest holds) apart from the pin,
  with `contextRevealWhen` on the pin or a pin rule. Below level 3 the context is drawn, and given
  to the chat, only when the pin is found, its context reveal holds, or the pin is revealed, and
  never when it names something unseen; the pin itself is drawn by its own rules (SPOILERS-12).
- **SPOILERS-45** A pin can carry a line of its own beside its `context`, `holds` (what a sealed
  chest holds), held back apart from both the pin and the context: a sealed chest's card always
  says its `context` (how a pair like "600 / 1000 A.D." works) and keeps back what it holds. The
  line is drawn on the card, and given to the chat, only when the pin is found, its
  `holdsRevealWhen` (on the pin or a pin rule) holds, the player revealed the pin, or the level is
  3, and never when it names something unseen; a pin with `holds` and no reveal keeps it until the
  pin is found. Like the context, it reaches the prompt through `pinAsShown` / `pinAsShownOnMap`
  (SPOILERS-44), the pin list and the tapped pin alike; a pin drawn by name whose line is held back
  has the card's "?" row with a Reveal for that line (SPOILERS-24), under its own key. A pack's
  `holdsRevealWhen` on a pin rule is checked for the ids it names like any condition. _(#520: the
  plugin drew a second pin in an opened chest's place)_
- **SPOILERS-47** A "?" row in a list (`UnseenRow`: "Not seen yet" with its "?" and Reveal) stands on
  a dark plate on a game's gold page too, never straight on the gold: its words and its "?" read at
  4.5:1 or better against what is behind them, on every game's page, including a row that is also
  a card (a chapter under "Still ahead" on Missions). _(#568 item 1: on Ship of Harkinian's gold
  Missions page the ten rows were pale on gold, a column of blank bars)_
- **SPOILERS-50** Placing a "?" row under its place adds no heading a level would not draw: level 1
  draws no "?" row, level 3 names every row, and level 2 places a row only under a place it
  already names (the test that names a row's heading, SPOILERS-07). _(#655 item 1)_
- **SPOILERS-51** A placed "?" row keeps its Reveal and its key (`row:<set>/<entry>`), so a reveal a
  device saved before the move still applies. _(#655)_
- **SPOILERS-52** A "?" row in a place the level keeps back (SPOILERS-07) is never placed under that
  place's name, however the row is drawn. _(#655)_
- **SPOILERS-20** A pin can carry a `storyLayer` (a pack's name for a stretch of the story, such
  as who stands where before and after an event), and a pin rule can match it
  (`match.storyLayer`), so a pack hides another layer's pins with `hiddenWhen` on its live read of
  the layer. Reading the layer is the pack's job. _(mabelguide-gamecube, 2026-12-16)_

## Gaps found after 0.6.0 (sdk 0.7.0)

- **SPOILERS-21** Items' key and token row draws a counter as its card is drawn (SPOILERS-18): a
  counter whose reveal doesn't hold, at nought, is a "?" with its Reveal at level 2 and left out
  at level 1. _(mabelguide-ps1 `abe1473`, 2026-12-16: the row showed the second castle's counters,
  so the pack had to leave them out of it)_
- **SPOILERS-22** What a level keeps back unnamed is counted only as far as it's known: a thing
  kept back whose found or reached state isn't read is never counted as not found. Missions'
  "3 more not reached yet" counts the quests known not reached, and those not read apart as
  "· 2" and the unknown mark (design rule 4); a checklist's "More not found yet" shows only when
  a row kept back is known not found; the walkthrough's "Still ahead: N more chapters" counts
  only chapters known to be ahead. _(2026-12-16, design rules 4 and 6)_
- **SPOILERS-23** A quest whose open rule (`availableWhen`) is unmet isn't drawn at levels 2 and
  3, whatever its progress counter reads; once open, progress above nought reads it reached and
  draws it. A pack whose progress counter fills before the quest starts gives the quest its real
  start as `availableWhen` (the build skill's "Mark spoilers"). _(mabelguide-gamecube `2318b9d`,
  2026-12-16: the Master Sword quest showed after one pearl. Reach stays progress above nought:
  the core can't tell a shared counter from the quest's own)_
- **SPOILERS-24** A pin drawn by name whose context is held back (SPOILERS-19) has, on its card,
  a "?" row with a Reveal for the context alone; pressing it shows the card again with the context.
  _(the maintainer's "a button under each question mark/item to reveal … per item")_
- **SPOILERS-25** At levels 1 and 2 the buttons under an AI reply name nothing unseen: no waypoint
  to a pin the map keeps back (the pin asked about aside), no "More info" on an item kept back, and
  no follow-up (the model's own included) whose label or question names something unseen or a
  pin kept back on this map. A revealed thing may be named. _(2026-12-16: a model that guessed a
  hidden pin's name got a button naming it)_
- **SPOILERS-26** A pack's chip may carry a `revealWhen`: at levels 1 and 2 it is offered only
  once that holds (at level 3 always, while its `when` holds), so a chip can name what that reveal
  keeps back. _(mabelguide-n64 `d527f9b`, 2026-12-16: Donkey Kong 64's level chips counted as
  always drawn)_
- **SPOILERS-27** A name is matched across look-alike apostrophes and quotes (’ ‘ ʼ ′ ` ´ as ',
  “ ” „ « » as "): a Ref title "Kokiri’s Emerald" names the item "Kokiri's Emerald", so it is held
  back with it. _(mabelguide-shipofharkinian `eb54174`, 2026-12-16: Ocarina's Ref titles with ’
  were drawn at levels 1 and 2)_
- **SPOILERS-28** A leading article ("The", "A", "An", any case) is optional in a name: the heading
  "Tower of the Gods" names the chapter "The Tower of the Gods", and the other way round, so it is
  held back with it and `spoilerProblems` names it. Only where two words or more follow the article:
  "The Key" and "The Village" keep theirs, so they don't name "Key Items" or "Kakariko Village".
  A bare article names nothing. _(mabelguide-gamecube, 2026-12-17: Wind
  Waker's held-back chapter "The Tower of the Gods" against its "Tower of the Gods" heading)_
- **SPOILERS-29** A Missions section can carry a `revealWhen` (`missionSections: [{ section,
  revealWhen }]`, a note now optional beside it). At levels 1 and 2, while it doesn't hold (unmet
  or not read), the whole section is left out: its heading, note, quests and counts, and no "N more
  not reached yet" in its place, so nothing hints at it; the chat keeps its heading and its quests'
  titles back as unseen names. Level 3 draws it by the usual rules. `spoilerProblems` reads the
  heading, the note and its quests' titles as drawn under that reveal, and names other
  always-drawn text that names the heading, or a quest of the section with no reveal of its own. _(the maintainer,
  2026-12-17, "1, hide both until the pearls": Wind Waker's "Tower of the Gods" heading and its
  "call it up" chip wait for the three pearls; until sdk 0.7.6 a heading was always drawn)_
- **SPOILERS-31** A Ref section whose entries are all left out at the level (SPOILERS-11) draws
  nothing: no heading, intro or count (a slot grid keeps its slots, QUEST-06). A section's count
  follows the level: the done count is over the entries drawn at level 1 and the whole set at
  levels 2 and 3, and the "revealed of all" count, which gives the total away, is drawn at level 3
  only. _(#208, 2026-12-22: Symphony of the Night's Ref drew "After the throne room" and "Endings
  0/5" at level 1.)_ A pack gating a section on its own condition (`revealWhen` on a Ref section,
  as SPOILERS-29 for Missions) and `spoilerProblems` reading a section's intro and badge need the
  sdk: not done here. Held by the unit tests in `ReferenceSections.test.tsx`; no offline UI check
  holds it, because no demo game draws an all-withheld Ref section. A future check needs a demo
  game with such a section and a way to tell the revealed-of-all badge from a done count (both
  read "0/N").
- **SPOILERS-32** A pack can gate a Ref entry on `revealOnly(why)`: nothing a game state holds
  opens it, so below level 3 it stays a "?" (or left out) until the player presses Reveal, and
  lifting an evidence group never opens it by itself. _(#206: Legend of Mana's arcs, LOM-02, took
  an absent flag for this, which opened them once a run read it.)_
- **SPOILERS-33** `openAfter(flag, { atLeast })` gates on a flag no run has proved together with
  a proved condition: the part opens only when both hold, so a misread flag can only hold a part
  back (Banjo-Kazooie's quiz, Super Mario 64's star doors). A flag read false or a proved half
  unmet holds it back; either unread leaves it unknown. _(#206)_
- **SPOILERS-34** `unpairedUnprovenGates(catalogue, unprovenFlags)` lists each Ref entry whose
  `revealWhen` reads an unproven flag with no proven condition that must also hold (the flag
  alone, in an `any`, or under a `not`); a plugin's pack test asserts it is empty. A `revealOnly`
  gate is not listed. A proven condition counts at any depth: an `all` is paired when any part
  must have a proven condition hold (an `all` part, an `any` whose every part does, a `not`
  swapping the two), so `{ all: [u, { all: [v, P] }] }` is not listed. Pairing is per
  condition, not a tautology check: a gate repeating one proven condition in opposite senses
  (`{ all: [u, { all: [P, { not: P }] }] }`) passes as paired, and a gate reading the unproven
  flag twice in contradictory ways (`{ all: [u, { not: u }] }`) may still be listed. _(#206, #300)_
- **SPOILERS-35** `spoilerProblems(catalogue, { entryNames: true, allowedNames })` also checks
  each gated Ref entry's name, its title before the comma, so a bare "Snacker" in always-drawn
  text names "Snacker, the shark of the bay"; `allowedNames` lists names the pack draws anyway
  (any case), which are never reported. Off by default, so a pack's existing test is unchanged.
  _(#206: Banjo-Kazooie's first manual tested full titles and a bare name slipped through.)_

## Gaps found by the Smash Bros. pack's boundary review (#244, sdk 0.31.0)

- **SPOILERS-36** A map floor can carry a `revealWhen` (`MapLayer.revealWhen`). At levels 1 and 2,
  while it doesn't hold (unmet or not read), the Map's floor buttons and dropdown leave the floor
  out, so nothing hints at it; level 3 draws every floor. The route's floor tags and the wayfinding
  readout still name a floor by its own name (not done: #244). The floor shown is listed whatever
  its reveal says: the player has seen it, and so is the floor they stand on, whichever floor they
  look at. With no position known the Map opens on the first floor not left out. The chat's prompt
  names no left-out floor either: its pins are counted as "?" pins, and an NPC or a note on it has
  no floor. `isFloorWithheld` in `@mabelguide/sdk` is the rule, for a
  plugin's test. _(#244, 2026-12-23: Super Smash Bros.' bonus stages listed a secret fighter's stage before
  the fighter was unlocked)_
- **SPOILERS-37** The chat's prompt gives the model a counter (`counters` in LIVE_STATE) only as
  Items draws it (SPOILERS-18): a counter whose `revealWhen` (or its set's) doesn't hold, at nought,
  is left out at levels 1 and 2, as a "?" card is not named, and so is one whose every counters row
  Items masks or leaves out; a counter drawn by name is given as before. _(#244, 2026-12-23: the model was given the secret fighters' record counters)_
- **SPOILERS-38** `spoilerProblems` also reads the text a pack draws that it didn't: a mission's
  `detail`, `where`, `location` and `needsText` (under the quest's and its section's reveals), a
  counter's label (under the counter's own reveal, its set's, or that of every counters row that
  lists it; a counter drawn under none is flagged) and a Ref section's `intro` (always drawn), so a plugin's pack
  test catches a gated name there. _(#244, 2026-12-23: the pack swept them with its own test)_

- **SPOILERS-40** A floor's `revealWhen` and a counter's (or its set's) are evaluated with the
  pack's catalogue as context, as a Ref entry's and a row's are (`createEvaluationContext`), so a
  `{ mission }` condition resolves rather than staying unknown and keeping the floor or counter
  back for good. The Map takes the catalogue as a prop (`MapPanelProps.catalogue`); with none, a
  `{ mission }` condition is unknown. The chat's prompt still reads a floor's reveal without it
  (more is kept back, never less). _(#330, from the review of #293)_
- **SPOILERS-41** At level 2 the chat's "not shown" line counts the counters SPOILERS-37 leaves
  out ("kept back by the player's spoiler setting"), in the `counters` kind, apart from those over
  the prompt's size limit; level 1 says nothing. A counter whose value the state doesn't carry is
  not counted: there was nothing to name. _(#330)_
- **SPOILERS-42** When every floor of a map is left out (SPOILERS-36) and no position is known, the
  Map still opens on its first floor, but lists no floor button or option and gives the floor no
  name (not in its list, not in the picture's alt text). A floor the player then picks is the
  shown one and is listed (SPOILERS-36), alone. _(#330: the first floor was shown and named)_
- **SPOILERS-43** An Items counters row's `revealWhen` and an item slot's (and a slot grid's) are
  evaluated with the pack's catalogue as context, as a counter's is (SPOILERS-40), so a
  `{ mission }` condition resolves once the mission is done and stays withheld until then. The row's
  reveal also decides whether the chat's prompt names the counters it lists (SPOILERS-37). _(#396)_
- **SPOILERS-44** A suggested question's pin (a chat chip) is one the Map lists: not one its pack
  hides (`hiddenWhen`), and given to the prompt as the level draws it (SPOILERS-19), so a context
  held back is not in the prompt of the pin the player asks about, whoever hands it over (a
  chip, a checklist row's Ask, the Map's Ask AI): the prompt takes the tapped pin as the Map draws it. _(#520: "Holds Tonic." reached
  the AI through a chip at the default level)_

## Security design (`.claude/rules/security-design.md`)

The chat sends the prompt to the player's AI provider. This change only removes fields from it
(and adds one line in the core's words); it sends nothing new.

| Field | Controlled by | Change |
|---|---|---|
| the level's sentence in guidance rule 3 | the core (three fixed strings) | new |
| `notShown`'s "kept back" counts | the core (numbers it computes, in its own words) | new, level 2 only |
| LIVE_STATE `flags` | registry/pack ids, values from game memory | unset flags left out at levels 1, 2 |
| LIVE_STATE `allObjectivesStatus`, `stageObjectives` | registry names, status from memory | not-done left out at level 1; counted (a number the core computes) at level 2 |
| LIVE_STATE `inventoryNotRead` | pack item names | counted, not named, at levels 1, 2 |
| LIVE_STATE `progressFacts` | plugin text (bounded, CHAT-08) | a fact naming something unseen left out |
| MAP_LANDMARKS, `context` | registry/pack | unseen pins left out, counted at level 2; a held-back context left out (SPOILERS-19) |
| CURATED_AREA_NOTES | registry hints | left out at level 1, or when one names something unseen |
| chips | core and pack text | a chip naming something unseen not offered |
| buttons under a reply (SPOILERS-25) | model text, pin and item names | one naming something unseen not offered; nothing is sent |
| actor facts (MAP-20) | plugin, from the player's game data | drawn on the card only; never in the prompt |

The receiver is the player's AI provider, as before. The reveals and level are stored on the
device and never sent anywhere but as the filter above.
- **SPOILERS-46** A location can carry `reachedWhen`, a condition saying the save has reached it. An
  area counts as visited (SPOILERS-12) when this device has seen the player there or its
  `reachedWhen` is met, so a save opened on a new device names the areas it has already been to:
  their pins, the Whole map's names and an exit's label (a pin in or leading to the area). A `reachedWhen` that is unmet or unknown
  (an unread flag) adds nothing: unknown is not reached, and the name stays kept back. _(#565
  item 2)_

## Pictures in Missions (#731)

- **SPOILERS-53** A walkthrough step's picture is a spoiler of its own, apart from its title, its
  map piece and who or what it shows alike. Below "Everything" a picture is drawn, and loaded,
  only for a step done or the next one: no later step's picture is requested at all, not only
  hidden. At "Only what I've found" the next step's picture waits for Hint (SPOILERS-55). _(#731)_
- **SPOILERS-54** The middle level is called "Where to go next" and is the default. In Missions'
  walkthrough, at "Where to go next": the next step shows its title, its place, what it needs and
  Show on map, with its directions and its picture of who or what behind one tap on Show how
  (SPOILERS-77 to 79); the steps after it in its chapter are blank "?" cards with no
  title (a step reached, or whose pack reveal holds, or revealed, is drawn); the chapters ahead
  are one line, "Still ahead: 8 more chapters", that opens nothing, as at the first level; a
  finished chapter still shows and the current one is open. "Only what I've found": the next
  step's title with the rest behind Hint, the later steps "?" cards, the chapters ahead counted.
  "Everything": every title and picture, every chapter. _(#731; changed by #840: the 2026-12-26
  "directions at once, with no Hint tap" gave the whole solution at the level meant for hints)_
- **SPOILERS-55** At "Only what I've found", before Hint is tapped, the next step's picture is
  the place only if the step's area is one visited (SPOILERS-12; a game that records no visits
  is not been there), and never who or what; after Hint it is drawn whole. _(#731)_
- **SPOILERS-56** A "?" card is the same size as the others and opens to its Reveal (SPOILERS-13)
  for that one step; on the phone's trail it is a "?" stop. A step list with no picture at all
  keeps its "?" rows. _(#731)_
- **SPOILERS-59** No step of a chapter is drawn as an empty picture box. A step the level names
  whose picture waits (the next one, at "Only what I've found" before Hint) shows its name with a
  "?" where the picture goes, on a card and on the phone's trail, and its picture is not asked for.
  The "?" stands for a step whose picture is kept back: it is drawn even when the guide has no
  picture for that step, since asking would reveal it (SPOILERS-53). The next stop's ring stays
  the accent colour with the "?" in it.
  Once Hint is tapped, the step's card or stop draws the picture the Next card now draws; the step
  after it starts at its own Hint again, and so does the same step when an earlier save makes it
  Next again. A chapter whose only picture is the one that waits is drawn as cards or the trail
  from the start, so Hint changes that picture and not the layout.
  The Next card itself draws no picture box at all when none is allowed. _(the lead on #733)_
- **SPOILERS-57** A level already saved keeps its level: the stored words are unchanged, only the
  name and its line in Settings and the first-open pop-up differ. Items, the Map, the Manual and
  the chat draw as the middle level drew them. _(#731)_
- **SPOILERS-58** No page, test, check, README or skill names the middle level by its old name
  ("What's left, not what it is") or says the next step waits for Hint at every level. _(#731)_

## A route's words (#745)

- **SPOILERS-60** One function (`pinNameAtLevel`, `spoilers/pinSpoilers.ts`) says what a pin is
  called at the level the page is on: its label where the level draws the pin by name, "?" where
  it draws it as a "?" or not at all. A pin the player routed to is no exception: the route still
  goes to it, and the pin stays a "?" on the Map, with "Next" alone as its label, until the level
  or a Reveal names it. (This replaces SPOILERS-12's "a pin the player routed to is theirs, and
  drawn".) _(#745)_
- **SPOILERS-61** Every word a route prints on a screen (the Map's route banner, the "Wayfinding
  to …" and "Waypoint sent to Map: …" toasts) names its pin with that function, at that screen's
  own level: from the pin's card, Missions, Items, Ref, the chat's waypoint and a nudge alike.
  _(#745)_
- **SPOILERS-62** A route or waypoint sent to the other screens carries pin ids and never a pin's
  name: the trail's label for one pin is the word "Wayfind" and its stop has no label, so a screen
  at a lower level names the pin as its own level does (SPOILERS-60). A route whose stop that
  screen keeps back reads "Route" there, whatever label it came with. _(#745)_
- **SPOILERS-63** The chat's chip for a one-pin route (`<words> on Map`) is said at the level of the
  screen the player asked on: "Route to <name>" where that level names the pin, the words of
  SPOILERS-66 and 67 where it holds the pin back. What goes to the other screens stays the pin's id and the word "Wayfind"
  (SPOILERS-62). _(#745)_
- **SPOILERS-64** A route to a pin that a screen's map does not have is named by the sender's
  level, never by the receiver's: the stop carries the pin's label only when the sender's level
  names the pin, and a screen that lacks the pin reads that label, or "?" when none came. A screen
  that has the pin always names it by its own level (SPOILERS-60), label or not. A screen that has
  not loaded its game names no pin ("?"). A pin hidden only by an unexplored cell, drawn in full
  before when routed to, is now a visible "?" at its true position: the route shows where it is
  anyway. _(#745)_
- **SPOILERS-65** A spotlight of a pin is named on the Map by the pin's own level, whatever label
  came with it, and is sent to the other screens as the pin's id with no label while the sender's
  level holds the pin back. "Route all" sends pin ids and no labels. A spotlight of an objective
  keeps the objective's own words. _(#745)_
- **SPOILERS-66** A route to the pin Next names, where the screen's level holds that pin back, says
  the step's own title, which every level shows on Next's card: the Map's banner and the "Wayfind"
  toasts read "Wayfind: <the step's title>". Each screen reads the title from its own Next state;
  nothing new goes to the other screens. The pin itself stays a "?" with "Next" at its side
  (SPOILERS-60). Where the level names the pin, its name is said as before. _(#745)_
- **SPOILERS-67** Any other pin the level holds back is routed to as "Wayfinding" alone (the banner;
  the toasts "Wayfinding" and "Waypoint sent to Map"): no colon and no "?", since "Wayfind: ?"
  reads as a fault. _(#745)_
- **SPOILERS-68** On a phone the longest step title of the three games' walkthroughs wraps in the
  route banner, and the banner's close button stays on the screen. _(#745)_
- **SPOILERS-69** The button under an AI reply for a pin the player tapped and the level holds back
  (the pin asked about, SPOILERS-25) names it "?" as the Map does: it reads "Set waypoint", its
  waypoint carries "?" and no label, and it still sets the route. _(#745)_
- **SPOILERS-70** What a screen calls a pin is built from the app's real state by one function of
  it (`pinNameWhenLoaded`, `pinNameOnMapWhenLoaded`), tested without a fake: with no game loaded
  nothing is named ("?"). _(#745)_
- **SPOILERS-71** The chat chip for a one-pin route to a pin the sender's level holds back follows
  SPOILERS-66 and 67: "Wayfind: <the step's title>" for the pin Next names (the title read from the
  sender's own walkthrough state), "Wayfinding" alone for any other held pin, never "Wayfind: ?".
  Where the sender's level names the pin the chip stays "Route to <name>". _(#745)_
- **SPOILERS-72** The waypoint button under a pin card's AI reply follows the same words: a held
  pin the player tapped reads "Wayfind: <the step's title>" if it is Next's pin, else "Wayfinding";
  a pin the level names reads "Wayfind: <name>" as before. _(#745)_
- **SPOILERS-73** Once the route to a held pin from a reply's button is on, the button reads "View
  waypoint" (with a map) or "Waypoint set" (without), with no colon and no "?". _(#745)_
- **SPOILERS-74** A route to Next's own pin where the level holds the pin back reads "Wayfind: <the
  step's title>" also when Next's step is in another place than the one the player is in or views
  (Show on map on Next's card): the toasts say it as for a step in the current place, never
  "Wayfinding" alone. The title is read from the screen's own walkthrough state; nothing new goes
  on the wire. _(#745)_
- **SPOILERS-75** A pin id names a pin only within its place (the same id is in many places), so a
  route to a held pin reads as Next's pin (SPOILERS-66, 74) only where the pin is in the place of
  Next's step: a route to a pin of the same id in another place reads "Wayfinding" alone, on the
  banner, the toasts, the chat chip and the waypoint button. A step that names no place is read in
  the place the screen is in (the player's, or the one the Map shows). A route says the place it
  was made in (`placeId` on its waypoint, the one id of a place, never a name), so a screen that
  views another place words it by that place; a route that says none (a sender from before) is
  "Wayfinding" alone. _(#774)_
- **SPOILERS-76** The chip of a pin shown on the Map (Show on map for a pin of another area) where
  the level holds the pin back says the step's title if it is Next's own pin (the same id in the
  same place, SPOILERS-75), else "Shown on the map": never "?" and never the pin's own name. The
  pin's own label is not sent with the highlight, so a map that cannot yet name the pin says
  "Pinned Location", not the name. _(#782)_

## How to do a step is one tap away (#840)

- **SPOILERS-77** At "Where to go next" the Next card shows the step's title, its place by name
  (where SPOILERS-55's place rule lets it be named), what it needs and Show on map. Its directions
  and the picture of who or what are behind one button, **Show how**, which opens them in the card.
  _(#840)_
- **SPOILERS-78** Show how is remembered for that step, among the player's reveals under the key
  `how:<step id>`: the card stays open after a reload, the step after it starts closed, and "Hide
  revealed again" closes it. It draws nothing the level keeps back apart from this step's
  directions. _(#840)_
- **SPOILERS-79** Until Show how is tapped, the Next card's picture is the place alone, by the
  rules SPOILERS-55 has for the first level (the visited place's whole picture, no spot, no ring,
  never who or what), and the step's own card in its chapter is as SPOILERS-59 says before Hint.
  A Show how tap draws the picture whole. _(#840)_
- **SPOILERS-85** A picture of a step's place (the Next card's, a step's card in its chapter, the
  trail's) on a floor that holds cells back (MAP-19, MAP-170, MAP-580) draws only the cells the Map
  draws now: the one function the Map asks, `cellViewFor`, says which, so the two can't disagree.
  The picture has no fog: at "Where to go next" the Map fogs the rooms not yet explored, and the
  picture leaves them out. If none of the floor's cells is drawn, there is no picture, as for a place
  not visited, and the Next card draws no picture box. A card in a chapter and a stop on the phone's
  trail keep their place as a plain space of the same size (nothing drawn in it; SPOILERS-59's empty
  box is not this: that one is a picture drawn with nothing in it), and so does one whose drawing is
  still loading or can't be read, so nothing moves when it arrives; the Next card and the mini picture
  draw nothing. Before Show how (Hint at "Only what I've found") that is all; after the tap the
  picture also draws the room the step's pin is in (the pin's `cell`, or, for a pin that names none,
  the room the drawing has at the pin's point), and the rooms round it stay as the Map draws them,
  never filled in. The pin's room is lifted only from what the level holds back: a room the floor
  keeps shut (`secretWhen`) or the game hasn't marked (`drawnWhen`) stays out, as on the Map. The
  picture is centred on the pin, with its ring, only where a drawn room is the pin's own; otherwise
  (its room is held back, or it names no room the drawing holds) it is the drawn rooms whole
  (MISSIONS-75) with no ring, since the Map withholds that pin (MAP-172). What counts as drawn is what the Map's own cut draws, so a floor whose
  only drawn cells cut nothing out has no picture. A floor with a `drawnWhen` is cut at every
  level, "Everything" too, as the Map's is (MAP-581); at "Everything" a floor with neither
  `exploredWhen` nor `secretWhen`, or none of them held back, is drawn as before. If the drawing
  can't be read the picture is left out, and asked for again, with no word; the pictures of one floor
  on a page ask for its drawing once. _(#1136; the issue
  author's pick: the spot with the room it is in)_
- **SPOILERS-80** "Only what I've found" is as it was (the Hint button, SPOILERS-54, 55).
  "Everything" shows the directions at once, with no Show how. _(#840)_
- **SPOILERS-81** One function, `stepHowOpen` (`packages/web/src/widgets/step-how.ts`), says
  whether a step's directions are drawn, and every place that draws them asks it: the Next card,
  and the step's Ask (the chat's "Help me with this step", whose prompt carries the directions, so
  it waits for them too). A side quest's `detail` (a mission's, and a timeline entry's) tells how
  too, so it asks the same function with a key of its own, `how:detail:<quest id>`: its Where,
  Needs, Reward and time stay drawn, the detail waits behind Show how ("Only what I've found":
  Hint, this visit only), and a done quest or entry draws it. The Map's Next card and a side
  quest's `steps` draw no directions, only a title or a label, and keep to that. A step that is
  not Next opens its directions with the tap that opens its row. _(#840)_
- **SPOILERS-83** A main mission's `detail` is drawn at once, at every level, with no Show how or
  Hint: in a game with no walkthrough it is plain facts (a cup's tracks, a medal's hits, a count
  of scenes), not a method, and a page of them under buttons hid nothing worth hiding. Only a
  side quest's detail (SPOILERS-81) waits. A pack's own mark for a detail that is a note, not
  a method, is left for later. _(#866)_
- **SPOILERS-84** While no save is read, a thing whose found or reached state is unknown, and whose
  pack gave no `revealWhen` (one the player has not revealed either), is a "?" at "Where to go next"
  and left out at "Only what I've found", never drawn by name; a title (quest, chapter, step, Ref
  entry) as an item. This is a state whose `phase` is `title` (`saveReadIn`), and only that: a
  `loading` screen, a cutscene, the menu and a pause read the save's last values, so a load in play
  or Castlevania's game over and movies never blink names to "?" and back. Everything is unchanged.
  The rule is `spoilerView`'s, so every place that asks follows it: Items, Missions and the
  walkthrough, Ref lists, pins, and the names the AI's prompt and its replies are cut by
  (`unseenNames`). Nothing is said to be missing, and no count changes: a thing kept back is counted
  as SPOILERS-22 counts one not read (the unknown mark, never "not found"). One unread value during
  play (an item the inventory doesn't carry) is as before. Enemies are QUEST-10's.
  _(the lead, 2026-12-29, #1061; the "?" for the AI prompt is a name left out of it, as any unseen name)_
- **SPOILERS-82** The first-open question and Settings say the level in one line: "Shows where to
  go next. How to do it is one tap away." The words are defined once, in `SPOILER_LEVEL_HELP`.
  _(#840)_
- **SPOILERS-86** A name that several areas share is known once the player has been to one of them, or is in
  one: a text that says it is no longer kept back for the others. Until then "Where do I go next?" was missing
  from Chat in Squall's room in Final Fantasy VIII, where 816 of 851 places share a name with another.
  _(the lead, 2026-12-31)_
- **SPOILERS-87** A name kept back that stands inside a longer name that may be shown does not hold a text back:
  with "Fry pan" kept back and "Thick fry pan" already told of, a shop that "Sells Thick fry pan" is shown. The
  longest name at a spot decides, among the names kept back and the names that may be shown. The other way
  round is as it was (a kept-back long name hides the text though the short name in it is known), and a kept-back
  name standing on its own elsewhere in the same text still hides it. A name in both lists is kept back. A name
  may be shown only when the player has been told of it: its item held, its place visited, its quest, chapter or
  Ref entry found or its `revealWhen` holding, or Reveal pressed ("already told of"); a title drawn at the level
  but not earned (a Ref entry nobody finds, a quest ahead) is not one, so the kept-back name inside it still hides it.
  _(#1432; the pinned plugins' texts that change by it are listed before it merges)_
