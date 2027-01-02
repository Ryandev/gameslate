# Achievements: what a game's list asks, from the save alone (#1172)

Built so far: ACHIEVE-01 to ACHIEVE-07, the list's format in the sdk (no screen yet). Every other
criterion is in italics with "(not built)" after its id, as
[README.md](README.md) asks; building it makes it bold, with its test, in the same pull request. Ids
are `ACHIEVE-01` onward (take the next with `yarn spec:next-id ACHIEVE`). `ACHIEVE` is in
`SPEC_PREFIXES`.

**Agreed by the maintainer, 2026-12-31** ("achievements look ok. Perhaps we just need to split the
achievements in the list from the ones we can track for the user & the ones we cannot"), from a
drawing in the real app. The aim is to help the player understand how to get them, not to track
results: "thats done on system" (the emulator, or the game's own platform, does the tracking and the
sending). The app never sends an achievement to anyone.

**The terms, read by the maintainer on 2026-12-31** (https://retroachievements.org/terms,
"Achievement Data"):

> Achievement titles, descriptions, and related metadata may be referenced or reused by third
> parties (eg: for tracking sites or community tools).
>
> Achievement trigger logic (the code and conditions that define how achievements are evaluated) is
> proprietary to the RetroAchievements community and may not be reused, redistributed, or
> reproduced without explicit permission.

So titles and descriptions may be in a plugin, credited and dated; trigger logic never; badge
pictures stay out (the text doesn't name them). **Decided (the maintainer, 2026-12-31).**

**Order (the maintainer, 2026-12-31):** this contract and the tab in the core (after the first two
parts of #1284); then The Wind Waker's links and marks in its plugin; Hollow Knight second (63
achievements look followable, but 45 need a field read that isn't read today).

**The clean-room rule** is in `.claude/rules/data-licensing.md`, "Achievement lists: a clean room": it also bars the code notes, and a link names the pack's ids, never an address. This spec points at it (ACHIEVE-05).

## Words

An **achievement** is one entry of a game's list. **Followable** means the pack links it to
something the save shows (an item held, a mark set, a counter): the pack states this, the core never
guesses. **Met** means those links show it done. A **chance closes** when a step of the game, once
done or passed, makes an achievement unreachable in that playthrough.

## The contract (`packages/sdk/src/catalogue/`, a new `achievements.ts`)

- **ACHIEVE-01** A pack's catalogue may hold `achievements`: an object with `entries` (the list),
  beside the list's own `credit`, `offWhen` and `offWhy`. Each entry has an
  `id` (the catalogue's id rule, up to 100 characters), a `title` and a `description` (plain text,
  ACHIEVE-21). `achievements` absent, or its `entries` empty (a bare `[]` is read as that),
  means the pack has no list: no tab (ACHIEVE-08) and nothing else changes; a pack with no list
  validates exactly as before. Held by: an sdk catalogue test, `achievements.test.ts` beside the
  schema.
- **ACHIEVE-02** Each achievement may also hold: `follow`, how the save shows it
  (ACHIEVE-03); `place`, a map pin and its map (ACHIEVE-29); `enemy`, the id of the Ref entry (the enemy's page) it is
  about; `easyToMiss`, a yes/no (absent is no); `safe`, a yes/no that its words hide nothing (absent is
  no, ACHIEVE-18); `closesAfter`, the id of the walkthrough step after which the chance closes
  (ACHIEVE-13, ACHIEVE-25), or `closes`, for a chance no step ends (ACHIEVE-36), never both;
  `group`, a short name, a kind, that folds a long list (ACHIEVE-26, ACHIEVE-31); `whyNot`
  (ACHIEVE-34); and `note` (ACHIEVE-35). The list itself may hold `offWhen` and `offWhy`
  (ACHIEVE-37) beside `credit`. No other field is allowed: a field the contract
  doesn't name fails the pack check, so a trigger, a badge picture or an address can't come in
  beside the words. Held by: the same test (an unknown field fails the strict schema: on an achievement, a thing of a
  list, a place, `closes`, the credit and the list). An id of any kind (`id`, `enemy`, `closesAfter`,
  a counter, a place's `pinId` and `locationId`) is the id rule and up to 100 characters, so a URL or
  a megabyte of text is refused.
- **ACHIEVE-03** `follow` is what makes an achievement followable: it holds the
  items, marks or counters the pack already reads that show it met, written as the pack's own
  conditions (the missions' `Condition`, evaluated by the sdk's `evaluate`), in one of the three
  shapes of ACHIEVE-30, and names what is left in the player's words, each thing still to get
  resolved from the save. Absent means "Mabel can't follow it" (ACHIEVE-12), and then `whyNot` is
  required (ACHIEVE-34). An empty `follow`, or one of no shape of ACHIEVE-30, fails the pack check. Held by: the same test, and a
  table test of `evaluate` over the conditions `followConditions` gives for each of the three
  shapes (a `number`'s is its counter at or above its target).
- **ACHIEVE-04** The list may carry one `credit`: who the words come from
  (`from`: `RetroAchievements`, only where the list was taken from them) and the date taken
  (`date`: `YYYY-MM-DD`, a real day). A list taken from RetroAchievements without both fails the pack check; a list we
  wrote ourselves carries none. Held by: the same test. _(Its showing on the tab, as plain text,
  and in the plugin's credits, SETTINGS-53, is not built: a web test of the credit line, under
  ACHIEVE-08.)_
- **ACHIEVE-05** The `follow` links are written from the achievement's description
  and our own data, never from RetroAchievements' conditions: nobody working on a list fetches or
  opens those, nor the code notes (`data-licensing.md`, "Achievement lists: a clean room"). A link names the pack's ids, never an address. Badge pictures are never in a list (no field takes one: ACHIEVE-02). Held by: the
  strict schema (ACHIEVE-02), a line in the `review-data-licensing` lens, and that rule.
- **ACHIEVE-06** When a list changes, the release check compares only ids,
  titles, descriptions and the credit's date against the version released before, and names each
  that was added, removed or reworded. A change to a link, a place or a flag is checked by the
  pack's own tests, not by this comparison, so a "refreshed" list can't carry anything else along.
  Held by: a test of the comparison (`compareAchievementLists`) over two made-up lists, one with a link changed alone reporting nothing.
- **ACHIEVE-07** The pack check reports an achievement whose `follow` names an
  item, mark or counter the pack doesn't have, a `place` of the wrong shape (ACHIEVE-29) or, where the pin is in the pack's own registry, not a pin of it
  (the pack's own test passes its maps' pins to `achievementPlaceProblems`, as for a mission's,
  MISSIONS-57),
  an `enemy` that is not a Ref entry (the item guide's entries are not Ref entries), a `closesAfter` that is not a walkthrough step, and two
  achievements with one id. Held by: the pack check's test, one case per refusal, on made-up
  packs.

## The tab (`packages/web/src/panels/MissionsPanel.tsx`)

- _ACHIEVE-08 (not built: #1172) Missions offers a third tab, "Achievements", only where the
  game's pack has a list (as Side Quests is offered only when it has something: MISSIONS-10). A
  game with no list shows no dead tab, and the first two tabs are unchanged. The tab holds the
  credit line (ACHIEVE-04) and the two parts below. Held by: a web test of the tabs with and
  without a list._
- _ACHIEVE-09 (not built: #1172) The three tabs, and the tab's content, fit at 320 px wide:
  nothing runs past the screen, no text is cut off, every row's tap area is 44 px or more. Held
  by: an offline check in `tools/ui-check-specs.mjs` that measures each box at 320 px, in both
  engines._

## Two parts

- _ACHIEVE-10 (not built: #1172) The tab has two parts, in this order, each under its own heading:
  "Mabel can follow" (the achievements with a `follow`) and "Mabel can't follow" (the rest). A part with
  nothing in it isn't drawn. Each achievement is in exactly one. Held by: a web test with a list
  of both kinds and with each part empty._
- _ACHIEVE-11 (not built: #1172) In "Mabel can follow", the ones flagged easy to miss come first,
  then the rest in the pack's order. Each row gives its title, what is left in the player's words
  (ACHIEVE-03), and where, as the pack's `place` names it. A row whose `place` is a pin on the map
  has "Show on map", which opens that pin as a mission's does (MISSIONS-55); one with no pin has
  none. Its count is one of the three shapes of `follow` (ACHIEVE-30), each shown as the drawing does ("15/18 · 3 left" with a bar): `things` gives "n/m · k left" (the four Pearls: "2/4 · 2 left"); `once` gives no count, only the pack's own words for what is left (clear the Forest Temple: the words say what remains), never a bare "not yet", or the met line; `number` gives "n/target" with its noun (20 heart containers: "14/20 · 6 left"). The plugin's author writes each from these. A row the save shows as met goes last, quietly, saying so in words (ACHIEVE-16), with no
  "Show on map". Held by: a web test of the order and of Show on map with and without a pin._
- _ACHIEVE-12 (not built: #1172) In "Mabel can't follow", each row gives its title and description, its `whyNot` (ACHIEVE-34) and,
  where the pack names one, the place (by name, with "Show on map" when it is a pin) or the
  enemy's page (it opens that Ref entry). It never shows a count, a tick, a ring or a total for
  the part: the save can't show these, and a number there would read as a score. Held by: a web test that the app's own words and marks in the part (not the list's titles or descriptions, which may say "75 Rupees") draw no digit, tick or ring, and an approved picture of it._

## The warning above Next

- _ACHIEVE-13 (not built: #1172) When the step that is Next (`walkthroughNow`, MISSIONS-69) is the
  `closesAfter` of an achievement the save doesn't yet show as met (or of one thing of its list, ACHIEVE-27; or of one that can't be followed, ACHIEVE-33; a `closes` chance warns by its own `soon`, ACHIEVE-36), the Next card has one warning
  above it, one line of words, that doing this step closes a chance for good. Several achievements
  closing at one step still give one warning. A game with no list, a Next that closes nothing and a
  Next that can't be read show none. Held by: a web test through the real Missions page, and an
  sdk table test of the step match._
- _ACHIEVE-14 (not built: #1172) The warning is the one drawn, with two buttons, "Show which" and "Not now": a line that says something is about to be lost and has nothing to press only worries a player. It names the achievement when the tab names it at the spoiler level chosen (ACHIEVE-17), and otherwise says the plain line that a chance is about to close, naming nothing the player hasn't met. "Show which" opens the Achievements tab with that one row revealed; "Not now" puts the warning away for that game, that achievement and that closing, also after a reload (the one thing remembered: nothing else about achievements is, ACHIEVE-32). It ends when that closing ends: for `closesAfter`, when Next leaves that step; for `closes`, when `soon` stops holding. The next time it holds, in another playthrough or round, the warning is there again. Held by: a web test of each button, of the words at two levels, and one that puts it away, reloads (still away), leaves the step or lets `soon` go false, and comes back (shown)._
- _ACHIEVE-15 (not built: #1172) The warning goes once the step is done or passed over
  (MISSIONS-37) and does not come back for it, and it is not drawn for an achievement the save
  already shows as met. It never hides or blocks the step's directions: Next draws as before with
  one more line above it. "Not now" is remembered per game, achievement and closing (ACHIEVE-14) and is not the same as the step being done. Held by: a web test that steps the save across the step, and one with the
  achievement already met._

- _ACHIEVE-25 (not built: #1172) A chance already gone (past its `closesAfter` and not met) stops offering what is left and "Show on map": the row says the chance has passed in this playthrough and goes to the end with the met ones. When the pack can't tell (steps done out of order), it says nothing. Held by: a web test with the save past the step and one with steps done out of order._
- _ACHIEVE-26 (not built: #1172) A long list is folded by `group`: a group per kind (its heading: ACHIEVE-31), closed but for the easy to miss. A list of 207 is never one wall of rows. Held by: a web test with a list of 200 that only the easy-to-miss rows and the group headings are drawn closed._

## Changes decided for the contract (the lead, 2026-12-31, #1172)

Written from the first two lists (The Wind Waker, 126, of which 70 can be followed; Majora's Mask,
96, of which 70). None is built, and no count has yet been compared with a game's screen
(ACHIEVE-22). The field names are the lead's; a limit marked "my pick" is the writer's, for the lead
to confirm. Every word a plugin gives here is hostile text (ACHIEVE-21): plain text, never markup
or a link. The number in brackets is the lead's item.

- _ACHIEVE-27 (not built: #1172) (1) `closesAfter` may also sit on one thing of a `things` list
  (ACHIEVE-30), as well as on the achievement: one figurine of a set can be lost while the rest
  can't. The warning (ACHIEVE-13) then comes only while that one thing is missing, and names it
  only as the tab does (ACHIEVE-17). The id is a walkthrough step, checked as ACHIEVE-07. Held by:
  an sdk schema test, a pack check case, and a web test with one thing of three missing and then
  found._
- _ACHIEVE-28 (not built: #1172) (2) Each thing of a `things` list may hold `revealWhen`, a
  condition (the checklists' own `Condition`, evaluated by `evaluate`). Until it holds, what is
  left never names that thing: it counts as "1 more not seen yet". Absent means it is named as
  ACHIEVE-17 says. Held by: an sdk test of the condition, and a web test of a list with one thing
  unseen (nobody named, "1 more not seen yet") and then seen._
- _ACHIEVE-29 (not built: #1172) (3) `place` is `{ pinId, locationId }`, a pin and its map, as a
  mission's row gives them (MISSIONS-55). A pin made only when the player's maps are built can't
  be looked up by the pack check: the check asks for the shape (and, for a pin in the pack's own
  registry, that it exists), and the plugin's own test holds the id. "Show on map" opens that pin
  on that map. Held by: pack check cases (a wrong shape refused, a built-later pin left to the
  plugin's test) and a web test of Show on map._
- _ACHIEVE-30 (not built: #1172) (4) `follow` has three exact shapes, and no other: `things` (a
  list: each thing has its words and its condition, and optionally `revealWhen` and
  `closesAfter`); `once` (`left`, the words for what is left, up to 120 characters, my pick, and a
  condition that shows it met); `number` (`counter`, which the pack reads, `target`, and `noun`,
  up to 40 characters, my pick). A yes or no draws its own `left` words, never a bare "not yet"
  (ACHIEVE-11). Held by: the strict schema test, one case per shape and one per refusal._
- _ACHIEVE-31 (not built: #1172) (6) A group's heading is seen while the group is closed, so it
  is a kind ("Bosses", "Figurines"), never a part of the story, or the group has a `revealWhen` of
  its own (a condition: until it holds, the group is not drawn and its rows count in "more not
  seen yet", ACHIEVE-17). A heading follows the title's limit (ACHIEVE-21). The check can only
  ask that a `revealWhen` is given where the plugin says its heading is not a kind; reading the
  words is the plugin's review. Held by: a web test that a closed group at the default level draws
  a kind or nothing, and a pack check case for the limit._
- _ACHIEVE-32 (not built: #1172) (7) The tab shows what the save shows now, and nothing is
  remembered about achievements. A mark that can go away again (a thing held for a while, items
  swapped in a rematch) is not a link of `follow`; where a link does go back, the row goes back
  with it. Held by: a web test that steps a save to met and back and sees the row return, and a
  test that nothing about achievements is saved but the "Not now" of ACHIEVE-14._
- _ACHIEVE-33 (not built: #1172) (8) One that can't be followed can still close: it may hold
  `closesAfter` or `closes` (ACHIEVE-36) with no `follow`. Mabel can't know whether it is done,
  so the warning (ACHIEVE-13) says "If you haven't already", and "Not now" puts it away
  (ACHIEVE-14). Its row in "Mabel can't follow" says what it had to be done before, by the
  spoiler level (ACHIEVE-17), and never that the chance has passed (ACHIEVE-25 is for the
  followable). Held by: a web test of the warning's words, of Not now, and of the row at two
  levels with the save past the step._
- _ACHIEVE-34 (not built: #1172) (9) `whyNot`: one that can't be followed says why, in a sentence
  of up to 200 characters (my pick), as plain text. Required when there is no `follow`, refused
  when there is one; the row draws it (ACHIEVE-12). Held by: a pack check case for each, and a
  web test of the row._
- _ACHIEVE-35 (not built: #1172) (10) `note`: one line for a doubt ("A smaller prize may count
  too"), up to 300 characters (the lead's, from the longest real note, 266), plain text, on either kind of row. Held by: a pack check
  case for the limit and a web test of the line._
- _ACHIEVE-36 (not built: #1172) (11) `closes: { by, soon, gone? }` sits beside `closesAfter`, for a
  chance the player can end at any time and not at a step of the story: `by`, what to keep from
  doing (words, up to 160 characters, the lead's, from the longest real one, 123); `soon`, when to warn (a condition: true once the
  player is close); and `gone`, the condition that shows it is over, left out where the save
  can't tell. A pack gives one or the other, never both. The warning shows while `soon` holds and
  the achievement isn't met; with `gone` true the row stops offering what is left (as ACHIEVE-25);
  with `gone` left out the row says nothing of it. Held by: a pack check case for both given, an
  sdk test of the conditions, and a web test of the warning and of `gone`._
- _ACHIEVE-37 (not built: #1172) (12) A list can be off for a file it doesn't fit (a
  randomizer's): an optional condition on the whole list, `offWhen`, with `offWhy`, one line (up
  to 160 characters, my pick; both field names are my pick too). While it holds, the tab says
  that line in place of the two parts, and no warning and no prompt line comes from the list
  (ACHIEVE-19). Held by: a web test with the condition held and not, and a prompt test._
- _ACHIEVE-38 (not built: #1172) (13) After a win some rows go back (another Heart Container
  after a win without any): nothing is remembered (ACHIEVE-32), and the row's `note`
  (ACHIEVE-35) says so. Held by: a web test that such a row returns when the save does, with its
  note drawn; which rows they are is the plugin's own test._

## Wording

- _ACHIEVE-16 (not built: #1172) The app never says "earned", "unlocked" or "achieved", in the tab,
  the warning or an AI prompt: it says what the save shows ("The save shows two of the four
  Pearls", "Nothing in the save yet"). It never says the achievement itself is done: only the
  emulator or the platform knows that. Held by: a test that scans the app's own words in the tab, the warning and the prompt for those words, never the list's descriptions, which are not ours._

## Spoilers

- _ACHIEVE-17 (not built: #1172) The tab follows the game's spoiler level (SPOILERS-01). At "Only
  what I've found" an achievement is named only once the save shows part of it met, or its place
  or enemy met; at "Where to go next" each unmet easy-to-miss one is a "?" row with its own Reveal, and the rest are one row, "31 more not seen yet", whose Reveal opens them; at
  "Everything" all are named. A row not named has a "Reveal" button, as other pages' do, for that
  one. Held by: a web test at each of the three levels, with Reveal, over a made-up list._
- _ACHIEVE-18 (not built: #1172) An achievement whose words nobody has marked counts as a
  spoiler: the default is "spoiler", and a title is shown unmet below "Everything" only when the
  pack marks it safe (`safe: true`), after someone has read it. A description is shown unmet only
  at "Everything". Held by: an sdk test (no mark means spoiler) and a web test of an unmarked
  achievement at every level._
- _ACHIEVE-19 (not built: #1172) The AI chat's prompt holds the list at the same level: a name or
  words the tab hides are not in it. Held by: a prompt-builder test at each level._

## Nothing leaves the PC

- _ACHIEVE-20 (not built: #1172) The first version makes no request, holds no key and asks for no
  account: nothing is fetched at runtime (the list is in the plugin), nothing is sent, and no field
  of the list is a URL (the credit is a name and a date). Held by:
  `tests/no-outbound-requests.test.ts` with its allowed list unchanged, a schema test that no
  field takes a URL, and PRINCIPLES.md, whose promises this feature leaves as they are._
- _ACHIEVE-21 (not built: #1172) The list's text is the plugin's, so hostile: it is drawn as plain
  text, never as markup or a link, under the shown-text rules of the plugin credits (SETTINGS-53):
  a title up to 120 characters, a description up to 320, each trimmed, not empty, with no control,
  bidi or zero-width character, no line or paragraph separator and no lone surrogate. The pack check refuses a list that breaks them; the web re-checks
  one achievement at a time, so a bad row is left out and the rest still show. The list's text
  never goes into a problem report (REPORTS-), and a pin or enemy link is checked against the
  catalogue before it opens anything (ACHIEVE-07). Held by: a table test of each refused character,
  a web test of one bad row left out, and a test that nothing from the list reaches a report._

## Done when

- _ACHIEVE-22 (not built: #1172) On a real save of The Wind Waker, every number the tab draws
  (what is left of each followable achievement, and the "more" count at the middle level)
  matches the game's own screen for the same save; a number the save doesn't give is not drawn.
  Held by: a check on that real save, written in that plugin's repo and named here, read against
  the game's screen._
- _ACHIEVE-23 (not built: #1172) On a real save, the warning shows before the step that closes a
  chance and is gone once the step is done: with the save before the step it shows, with the save
  after it, it doesn't. Held by: a web test with two saves, and the same two on the real game._
- _ACHIEVE-24 (not built: #1172) At the default level (SPOILERS-02) no unmet achievement's name
  shows anywhere in the app: not on the tab, not in the warning, not in the chat. Held by: an
  offline check in `tools/ui-check-specs.mjs` at the default level, and a prompt test._

## Security of the design (`security-design.md`)

What goes out: **nothing**. No key, no account, no request; the list is in the plugin and is read
on the PC (ACHIEVE-20).

| Field | Who controls it | Where it ends up |
|---|---|---|
| An achievement's id, title, description | the plugin: hostile text | plain text on the player's own screens only, with length and character limits, one row at a time (ACHIEVE-21) |
| The credit's name and date | the plugin | plain text, no link (ACHIEVE-04, ACHIEVE-20) |
| A `place` pin id, an `enemy` Ref id, a `closesAfter` step id | the plugin | looked up in the catalogue, by the pack check and again before opening anything (ACHIEVE-07) |
| `follow`'s counters, a thing's `revealWhen` and `closesAfter`, `closes`' conditions, `offWhen`, `place`'s `pinId` and `locationId` | the plugin | evaluated by the core's own `evaluate` over the save, or looked up in the catalogue; never run as code (ACHIEVE-27 to ACHIEVE-38) |
| `follow`'s words (`left`, `noun`, each thing's words), `whyNot`, `note`, `offWhy`, a group's heading, `closes.by` | the plugin: hostile text | plain text, length-limited (my picks, ACHIEVE-30 to ACHIEVE-37), one row at a time, never in a report |
| What is left, and met | the core, from the save through the pack's own conditions | the player's own screens; never in a report, never sent |

Assumptions applied: anything a plugin controls is hostile (a title could carry what the plugin
read, so the list's text is never put in a report, an error, a link or a URL); there is no receiver.
A design that adds a request (Later, below) fills in this table with who receives each field, and
gets `/review #<issue>`, before it is built.

## Later (not the first version; no ids reserved)

Each needs its own criteria written, a security read of its design before it is built, and the
maintainer's go. All of them are read only, off until the player switches them on, with the key
held by the core and never given to a plugin, and the answers never given to a plugin.

- **Ticks through RetroAchievements:** the player's own web API key and user name, typed in by the
  player (never read from `retroarch.cfg`), sent from the core only, with the game's number there
  (from the core). Softcore first; hardcore is unconfirmed until they answer about companions that
  only read. Through their API only: their robots.txt keeps AI crawlers off the site's pages.
  (`docs/plugin-architecture.md`, "Later, when a plugin needs it", item 5: the key is held by the
  core and attached by it.)
- **Ticks through Steam:** Valve's documented web service only, never Steam's own files on the PC
  and never by connecting as the game (that connection can also unlock). Valve's model is one key
  per application, kept confidential, which a program on the player's PC can't do; running a
  server for it is not wanted. A key per player is to be asked about first.
- In both, a tick says what the platform holds, in words that say so, and never that the app gave or
  sent anything (ACHIEVE-16).
