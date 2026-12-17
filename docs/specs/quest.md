# Quest: the reference page

- **QUEST-01** Reference sections open and close, and an entry with a summary shows its details
  only when it's tapped. _(the maintainer, 2026-12-08)_
- **QUEST-02** In a section drawn as slots, every slot is named: under its icon, or inside the
  slot where there's no icon yet. _(the maintainer, 2026-12-09)_
- **QUEST-04** One slot is picked at a time on the page: picking one in another section moves the
  cursor there, and only its details show. _(2026-12-09)_
- **QUEST-05** An entry's details give where to get it, then what it's for as bullets. _(the
  maintainer, 2026-12-09)_ Amended 2026-12-16: where to get it is the labelled Where line of
  QUEST-07, no longer a bold sentence. _(the maintainer, on the design call: "Looks better, but I'd split per reward line and lead with count under gold skulltulas '20 - stone of agony\n30 - bigger wallet' or something like that otherwise sounds good go for it")_
- **QUEST-06** In a slot grid, an entry not unlocked yet keeps its place, so nothing is spoiled:
  an empty place at spoiler level 1, a "?" with its Reveal at level 2, greyed at level 3
  (SPOILERS-11; until 2026-12-16 under Ref's "Unlocked" tab, QUEST-03, retired). _(2026-12-09)_
- **QUEST-07** An opened Ref entry gives its facts on labelled lines, as an opened checklist row
  and an item's details do (ITEMS-32, ITEMS-34): **Where**, **Needs** and **Reward**, in that
  order, a reward in tiers one line a tier (ITEMS-35); then the rest of its notes. A fact the
  pack doesn't give has no line, and there is no placeholder. _(the maintainer, 2026-12-16,
  design call 2, Ocarina of Time's Gold Skulltulas: "Looks better, but I'd split per reward line and lead with count under gold skulltulas '20 - stone of agony\n30 - bigger wallet' or something like that otherwise sounds good go for it")_
- **QUEST-08** A Ref entry that isn't a catalogue item (Gold Skulltulas, Pieces of Heart) can
  still show the game's picture for it, where an item's picture is drawn: before its title on
  its row or card, and in its slot in a slot section (which then takes it in place of an item).
  An entry naming an item shows the item's picture, even if it names its own too. _(the design
  audit, 2026-12-16: such entries were the only Ref rows with no picture; the maintainer: "just
  go address all comments")_
- **QUEST-09** A pack's actor notes (MAP-20) may also be a Ref section (`actorNotes.reference`):
  every enemy or actor the file names (`name`), in the file's order, which is the game's own list
  where it has one, each opening the same facts its pin's card shows (HP, the game's numbers,
  what hurts it, what it drops). The section is offered once the file is built; an actor with no
  name is on pin cards only. Its heading counts those met over those whose record is read.
  _(the maintainer, 2026-12-17, in a live review of Symphony of the Night: "can we add an enemies
  section under Ref?")_
- **QUEST-10** Below spoiler level 3, Ref's list of enemies names one once the game records the
  player has met it (`seenWhen`, a game's own bestiary or enemy-list bit) or once its record
  isn't read (unknown is never "not met"); one the game keeps no record of, and every one before
  the game's state arrives, waits for level 3. At level 2 the unmet are one count under "Not met
  yet" and the rest one under "Not tracked", never counted as not met; at level 1 the unmet are
  "More not met yet" with no number, and the heading counts only the met (level 2 counts the met
  over those whose record is read, as QUEST-09). _(the lead, 2026-12-17, for QUEST-09:
  design rule 11, and ITEMS-44's one count for a list of hundreds)_
- **QUEST-11** An actor note may name its picture (`picture`, an image of the game's own art its
  asset code builds on the player's PC). Ref's list of actors shows it small before each name it
  shows, and the actor's card, opened from that row or from a pin or live dot on the map, shows it
  above the facts, scaled up without smoothing so its pixels stay sharp. An actor the list keeps
  back (QUEST-10) shows no picture, as it shows no name; a picture not built yet is left out, never
  a broken image. _(the maintainer, 2026-12-17, testing Symphony of the Night's Enemy List: "we
  could of had rendered images for the enemy list?")_
- **QUEST-12** An actor note's drop may carry the game's own record that the player has had it
  (`hadWhen`, a rare-drop bit). The card, on a pin or opened from Ref's list, ticks that drop once
  the record holds, spoken "Had"; while it's unmet, unread, or before the game's state arrives,
  the drop has no mark (never "not had"). A drop with no record has none. _(the lead's brief,
  2026-12-17, from Symphony of the Night's completionist audit: "rare drops on each enemy card
  with a tick once had, only if the game records it")_