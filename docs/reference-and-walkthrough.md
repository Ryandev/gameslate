# The guide that has read your save: Reference and Walkthrough

Status: design for the Ocarina of Time proof of concept (Ship of Harkinian), 2026-12-08.

## Why

A walkthrough guide answers three questions: what do I do next, how do I do it, and what have
I missed. GameSlate already answers the third better than a guide (pins and checklists tick off
from the save) and knows where the player is. It doesn't yet say what to do next or how. This
design adds that, for one game first, and iterates from there.

**Decided (the maintainer, 2026-12-08):**

- Build it out for Ocarina of Time (Ship of Harkinian) as a proof of concept, then iterate.
- The Reference holds the game's items (what each does, how to find it) and its secrets, each a
  collapsible section whose details show only on tap.
- A walkthrough deep enough to get a stuck player moving again, not a room-by-room guide. Where
  the route matters, the map shows it: a step links to its pin.
- The look uses the game's own iconography, from the player's files (the extracted icons).
- Per-game skins come from the game's own assets. IGDB is parked.

**Decided (the maintainer, 2026-12-21): Ref reads like the manual that came with the game.** "think
of [the Ref page] a little like the manuals that used to come with some games, maybe it tells you
the backstory, maybe it reveals the story up to where you are currently in the game, maybe it has
an NPC list as well as enemies, maybe it has a items list in the game", and: "add it to SoH OOT/MM
games, they are already well built & can be done separately. we can trial run it on that, revise
& then build out the rules for the rest."

- Sections in a manual's order: Backstory (shown from the start), The story so far (one entry
  per walkthrough chapter, revealed as the chapter is reached), Characters (revealed when met,
  by the game's own flag or the chapter they first appear in), Enemies (QUEST-09), Items, How
  to play.
- The spoiler levels decide what shows, as for every Ref entry; text is in our own words.
- Trial first on Ocarina of Time and Majora's Mask, using the sdk's Ref entries as they are
  (`revealWhen`, `summary`, `notes`, `rows`). The rules for the other games, and any contract
  change, come after the maintainer has revised the trial.

## What the player sees

### Reference: Items

One section per kind (equipment, items, songs, quest items, bottles and trade items, upgrades).
Each item is one row: its in-game icon, its name, and whether you have it (from the save). Tap
the row to open it:

- **What it does**, in a sentence or two.
- **Where to get it**: the place and what you need first ("Needs: Slingshot"). Hidden behind
  the tap, like everything that could spoil.
- **Show on map** when the place has a pin on the current map.

### Reference: Secrets

One section per kind (Great Fairy Fountains, Hidden Grottos, Pieces of Heart, Big Poes, Gold
Skulltulas, and so on), with its own notes. Each secret's row shows only its name and whether
it's done; the details open on tap.

### Walkthrough (in Missions)

Chapters in story order: Kokiri Forest, Inside the Deku Tree, Hyrule Field and Castle, Death
Mountain and Dodongo's Cavern, Zora's Domain and Jabu-Jabu, the Temple of Time, then the Forest,
Fire, Water, Shadow and Spirit Temples, and Ganon's Castle. Each chapter holds 3 to 8 short
steps (a sentence or two each). A step:

- is crossed off by a condition on the save (a flag, an item), never by hand;
- says what it needs first, with icons ("Needs: Slingshot"), each one showing whether you have it;
- links to its pin (the chest, the door, the exit): "Show on map" opens the map with the route
  trail when the pin is on the current map, else names the area it's in;
- has an "Ask about this step" button that gives the chat that step's facts, so its answer is
  grounded, not recalled.

**Next card.** At the top of Missions: the chapter you're in and its first step not done,
behind a tap ("Show next step") so a glance doesn't spoil it.

**Where it lives.** Missions, above the main quests, because Missions is already "what's done,
from your save". Easy to move if it reads better under Reference.

## Content rules

- **Our own words, any length.** Copyright protects a guide's wording and its selection and
  arrangement, not the game's facts (`data-licensing.md`). Write from verified facts; check
  against several sources, never follow one; reword any run of 6+ words shared with a source;
  name the sources in the commit message only.
- **No game text.** Names of items, places and characters only; no dialogue, signs or item
  descriptions from the game.
- **Every condition is a read the decoder makes** (an item, a flag, a counter), or one we add
  and test against Ship of Harkinian's source. A step with no reliable condition isn't
  crossed off: it reads "not tracked", never done.
- **Randomizer and Master Quest:** the walkthrough is wrong under either. Detect them and show
  "Walkthrough unavailable for this seed" rather than wrong steps (a later step of the proof of
  concept).

## The contract (sdk, shared)

All additions are optional, so no plugin needs a change.

- `ReferenceEntry.item`: a catalogue item id. The row takes its icon and its owned state.
- `ReferenceEntry.done`: a condition that crosses the row off (a secret found).
- `ReferenceEntry.summary`: one line always shown; `notes` and `rows` become the tap-to-open
  part when present with it.
- `ReferenceEntry.needs`: item ids needed first.
- `ReferenceEntry.pinId`: the pin to show on the map.
- `catalogue.walkthrough`: `{ chapters: [{ id, title, locationId?, steps: [{ id, text, done,
  needs?, pinId?, locationId? }] }] }`. A chapter is done when every tracked step is. A chapter and a
  step may carry `when`, the story they belong to: unmet or unread, they aren't there (MISSIONS-67).
- Later: `catalogue.theme` (the per-game skin, below).

The web draws all of it with generic widgets. Nothing in the core knows Ocarina of Time.

## Per-game skin

1. **A theme each pack declares**, in our own design: accent colour, its ink, paper tint. Plain
   data, committed, no licence question.
2. **The game's own art**, from the player's files: icons today (items, quest items, songs), and
   later a title logo or key art extracted like the icons. Local tier, never committed.

## Order

1. The contract above, with tests, and the generic widgets (Reference rows with icon, state and
   tap-to-open; the walkthrough list and Next card).
2. Ocarina of Time: Inside the Deku Tree end to end (its items, secrets and chapter), so it can
   be tried in `yarn ui:demo` and on the PC.
3. The rest of the chapters, items and secrets.
4. The theme, then the randomizer and Master Quest guard.
