# Achievements: what a game's list asks, from the save alone (#1172)

Spec only: nothing here is built. Each criterion is in italics with "(not built)" after its id, as
[README.md](README.md) asks; building it makes it bold, with its test, in the same pull request. Ids
are `ACHIEVE-01` onward (take the next with `yarn spec:next-id ACHIEVE`). The first bold one also
puts `ACHIEVE` into `SPEC_PREFIXES`.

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

- _ACHIEVE-01 (not built: #1172) A pack's catalogue may hold `achievements`: a list. Each has an
  `id` (the catalogue's id rule), a `title` and a `description` (plain text, ACHIEVE-21). Absent or
  empty, the pack has no list: no tab (ACHIEVE-08) and nothing else changes; a pack with no list
  validates exactly as before. Held by: an sdk catalogue test, `achievements.test.ts` beside the
  schema._
- _ACHIEVE-02 (not built: #1172) Each achievement may also hold: `follow`, how the save shows it
  (ACHIEVE-03); `place`, a map pin's id; `enemy`, the id of the Ref entry (the enemy's page) it is
  about; `easyToMiss`, a yes/no (absent is no); and `closesAfter`, the id of the walkthrough step
  after which the chance closes (ACHIEVE-13, ACHIEVE-25); and `group`, a short name (a part of the story, a kind) that folds a long list (ACHIEVE-26). No other field is allowed: a field the contract
  doesn't name fails the pack check, so a trigger, a badge picture or an address can't come in
  beside the words. Held by: the same test (an unknown field fails the strict schema)._
- _ACHIEVE-03 (not built: #1172) `follow` is what makes an achievement followable: it lists the
  items, marks or counters the pack already reads that show it met, written as the pack's own
  conditions (the missions' `Condition`, evaluated by the sdk's `evaluate`), and names what is left
  in the player's words, each thing still to get resolved from the save. Absent means "Mabel can't follow it" (ACHIEVE-12). An empty `follow` fails the pack check. Held by: the same test, and a
  table test of `evaluate` over the links._
- _ACHIEVE-04 (not built: #1172) The list may carry one `credit`: who the words come from
  (`RetroAchievements`, only where the list was taken from them) and the date taken
  (`YYYY-MM-DD`). A list taken from RetroAchievements without both fails the pack check; a list we
  wrote ourselves carries none. The credit shows on the tab (ACHIEVE-08) as plain text, and in the
  plugin's credits (SETTINGS-53). Held by: the same test, and a web test of the credit line._
- _ACHIEVE-05 (not built: #1172) The `follow` links are written from the achievement's description
  and our own data, never from RetroAchievements' conditions: nobody working on a list fetches or
  opens those, nor the code notes (`data-licensing.md`, "Achievement lists: a clean room"). A link names the pack's ids, never an address. Badge pictures are never in a list (no field takes one: ACHIEVE-02). Held by: the
  strict schema (ACHIEVE-02), a line in the `review-data-licensing` lens, and that rule._
- _ACHIEVE-06 (not built: #1172) When a list changes, the release check compares only ids,
  titles, descriptions and the credit's date against the version released before, and names each
  that was added, removed or reworded. A change to a link, a place or a flag is checked by the
  pack's own tests, not by this comparison, so a "refreshed" list can't carry anything else along.
  Held by: a tool test over two made-up lists, one with a link changed alone reporting nothing._
- _ACHIEVE-07 (not built: #1172) The pack check reports an achievement whose `follow` names an
  item, mark or counter the pack doesn't have, a `place` that is not a pin of the pack's registry,
  an `enemy` that is not a Ref entry, a `closesAfter` that is not a walkthrough step, and two
  achievements with one id. Held by: the pack check's test, one case per refusal, on made-up
  packs._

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
  none. Its count is one of three shapes of `follow`, each shown as the drawing does ("15/18 · 3 left" with a bar): a list of things to get gives "n/m · k left" (the four Pearls: "2/4 · 2 left"); a yes-or-no gives no count, only "not yet" or the met line (clear the Forest Temple); a number to reach gives "n/target" (20 heart containers: "14/20 · 6 left"). The plugin's author writes each from these. A row the save shows as met goes last, quietly, saying so in words (ACHIEVE-16), with no
  "Show on map". Held by: a web test of the order and of Show on map with and without a pin._
- _ACHIEVE-12 (not built: #1172) In "Mabel can't follow", each row gives its title and description and,
  where the pack names one, the place (by name, with "Show on map" when it is a pin) or the
  enemy's page (it opens that Ref entry). It never shows a count, a tick, a ring or a total for
  the part: the save can't show these, and a number there would read as a score. Held by: a web test that the app's own words and marks in the part (not the list's titles or descriptions, which may say "75 Rupees") draw no digit, tick or ring, and an approved picture of it._

## The warning above Next

- _ACHIEVE-13 (not built: #1172) When the step that is Next (`walkthroughNow`, MISSIONS-69) is the
  `closesAfter` of an achievement the save doesn't yet show as met, the Next card has one warning
  above it, one line of words, that doing this step closes a chance for good. Several achievements
  closing at one step still give one warning. A game with no list, a Next that closes nothing and a
  Next that can't be read show none. Held by: a web test through the real Missions page, and an
  sdk table test of the step match._
- _ACHIEVE-14 (not built: #1172) The warning is the one drawn, with two buttons, "Show which" and "Not now": a line that says something is about to be lost and has nothing to press only worries a player. It names the achievement when the tab names it at the spoiler level chosen (ACHIEVE-17), and otherwise says the plain line that a chance is about to close, naming nothing the player hasn't met. "Show which" opens the Achievements tab with that one row revealed; "Not now" puts the warning away for that step, also after a reload. Held by: a web test of each button, of the reload, and of the words at two levels._
- _ACHIEVE-15 (not built: #1172) The warning goes once the step is done or passed over
  (MISSIONS-37) and does not come back for it, and it is not drawn for an achievement the save
  already shows as met. It never hides or blocks the step's directions: Next draws as before with
  one more line above it. "Not now" is remembered per step and is not the same as the step being done. Held by: a web test that steps the save across the step, and one with the
  achievement already met._

- _ACHIEVE-25 (not built: #1172) A chance already gone (past its `closesAfter` and not met) stops offering what is left and "Show on map": the row says the chance has passed in this playthrough and goes to the end with the met ones. When the pack can't tell (steps done out of order), it says nothing. Held by: a web test with the save past the step and one with steps done out of order._
- _ACHIEVE-26 (not built: #1172) A long list is folded by `group`: a group per part of the story or per kind, closed but for the easy to miss. A list of 207 is never one wall of rows. Held by: a web test with a list of 200 that only the easy-to-miss rows and the group headings are drawn closed._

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
  bidi or zero-width character. The pack check refuses a list that breaks them; the web re-checks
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
