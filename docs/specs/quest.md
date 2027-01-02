# Quest: the reference page

- **QUEST-01** Reference sections open and close, and an entry with a summary shows its details
  only when it's tapped. _(the maintainer, 2026-12-08)_
- **QUEST-96** An entry with a `summary` that also has a `sequence` draws its motion (the arrows
  of a spell's inputs) in its row, under the summary, whether the row is closed or open, as an
  entry without a summary draws it; it was silently left out (#626). An entry with a summary and no
  `sequence`, and one with a `sequence` and no summary, are as before. _(#626)_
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
- **QUEST-10** Below spoiler level 3, Ref's list of enemies names one only once the game records
  the player has met it (`seenWhen`, a game's own bestiary or enemy-list bit) is **met**. One whose
  record isn't read (a title screen, a load, a flag the state doesn't carry), one the game keeps no
  record of, and every one before the game's state arrives, waits for level 3 (unknown is never
  "not met", and never a name). The names of a list open while the game loads go until the load
  ends: the last read state is not kept. A pack that sets `namesSafe` (QUEST-14) names them all.
  At level 2 the unmet are one count under "Not met
  yet" and the rest one under "Not tracked", never counted as not met; at level 1 the unmet are
  "More not met yet" with no number, and the heading counts only the met (level 2 counts the met
  over those whose record is read, as QUEST-09). _(the lead, 2026-12-17, for QUEST-09:
  design rule 11, and ITEMS-44's one count for a list of hundreds; the unread no longer named,
  the lead, 2026-12-29, #1065)_
- **QUEST-11** An actor note may name its picture (`picture`, an image of the game's own art its
  asset code builds on the player's PC). Ref's list of actors shows it small before each name it
  shows (a grid tile when the list is a grid, QUEST-80), and the actor's card, opened from that row or from a pin or live dot on the map, shows it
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
- **QUEST-13** An actor note may give `where` (lines: where it is met, a line to a group) and
  `tip` (a sentence on how to fight it), each longer than a `stats` value may be. The card, on a
  pin or opened from Ref's list, draws **Where** first and **Tip** last, after the labelled lines
  (design rule 10), and a pack's `stats` rows may repeat a label. Below level 3 the Where line is
  a "?" with its Reveal until the game records the actor met or the player reveals it; a line the
  pack gave nothing for is left out. _(#143, from Doom's Ref monsters: the tip and the levels sat
  in `stats`, capped at 80 characters and drawn before Drops)_
- **QUEST-14** A pack may say its actors' names are no spoiler (`actorNotes.reference.namesSafe`,
  as the game's own manual lists them): Ref's list then names every one at every level, met or
  not, with no "Not met yet" or "Not tracked" count, while what they hold (QUEST-13's Where) waits
  as before. Without it the list behaves as QUEST-10 says. _(#143: for Doom, with no record of
  meeting a monster, the whole list was "Not tracked: 19" until the level was Everything. The
  ticket offered "a pack- or section-level way" or a decision that the behaviour stands; this is
  the section-level way, the smaller of the two)_
- **QUEST-15** The actors the list keeps back that the game keeps no record of are said as the
  count "Not tracked: N" with the unknown mark. A section in which no actor has a record of being
  met says "not tracked" once, by its title, and its rows carry no mark each. _(#143 points 1 and
  4)_
- **QUEST-16** An actor the game keeps no record of is drawn grey at full brightness in a dashed
  frame; one known not met is dimmed as well, as an item not held is (design rule 2). The card a
  row opens draws its picture in the same state as the row's, so opening a row never looks like
  marking it met; a pin's card, which has no row, is in colour. _(#143 points 2 and 3)_
- **QUEST-18** A Ref entry's picture (QUEST-08) draws as an enemy's does (QUEST-11): the small
  icon in its row as before, and, once a row with a summary is opened, the large framed picture
  (up to 224 by 160 px, pixelated) at the top of what opens. Both lists draw it with one
  component and one class, so they can't drift, and an opened Ref row takes the whole row of the
  list, so the picture is as wide as an Enemies one at the phone's width and at iPad landscape
  (`ui:demo` opens one of each and compares). A row drawn as "?" (SPOILERS-13) draws no
  picture, large or small. _(#236)_
- **QUEST-17** Opening an actor in Ref's list brings it into view and closes the one open before:
  one is open at a time. _(#143 point 5; design rule 11 of the UI checklist)_
- **QUEST-19** A Ref section that isn't a slot grid or the list of enemies draws its entries one
  per row at full width, in order, however wide the screen: an iPad in landscape shows no second
  or third column. (The enemies are a grid of pictures: QUEST-80.)
  _(the maintainer, 2026-12-22, on #223: "its 1 column, many rows. Do that instead of 3 columns
  many rows (ipad landscape)")_
- **QUEST-20** A pack's Ref list of enemies may name its filters: each a kind (boss or not, area)
  with its own choices, each choice a chip. The list stays one list; a pack that names none
  reads as before. The chips are drawn above the list (QUEST-23). _(#458, the maintainer,
  2026-12-24: "how about a filter under enemies instead, in case we want different filters later
  like by area etc")_
- **QUEST-21** An enemy's facts may say which choices of which filters it is in, several choices
  of one filter allowed (met in two areas); a filter or choice the list doesn't declare, a
  repeated id, or an area filter that starts on "here" with no choice naming a place is a problem
  the pack check reports, never drawn as if it were fine. _(#458)_
- **QUEST-22** A filter's choice may be held back by a condition (an area not reached), so below
  the "Everything" spoiler setting it is not offered before then; a condition naming something the
  pack doesn't declare is reported by the pack check. (QUEST-24 holds it back.) _(#458, the maintainer, 2026-12-24: "an area not reached isn't offered")_
- **QUEST-23** Above a Ref list of enemies that names filters, a row of chips: "All" once, then
  every filter's choices in the same row, the places first and the other kinds (Bosses) after them. One
  chip is held at a time: a tap narrows the list to the enemies in it and lets go of the one before,
  and "All" lists everyone. _(the maintainer, 2026-12-26: "I just want 1 'All' … just All, Enemies by
  location, Bossess"; it was a row for each kind, which combined)_ The
  choice is kept while the page is open, not after a reload. A filter whose area starts "here"
  (`startsOnHere`) starts on the choice naming the place the player is in, when there is one. A
  There is no search box: buttons only (#523, the maintainer). When nothing is left the
  list says why: which filters are on; when the chip's enemies are all held back it says none
  are met yet ("No bosses met yet.", "No enemies in Keep met yet."), naming none and giving no
  count. The line of how many are "Not met yet" and "Not
  tracked" (the whole list's, as it is without any chip) is drawn only while no chip is held; it is never counted from the chips. _(#458, the maintainer, 2026-12-24;
  the lead's review: a whole list's number under a filtered one reads as a mistake)_
- **QUEST-24** Below "Everything", a choice whose `revealWhen` is not met is not offered as a
  chip, and one chosen before is let go when it is no longer offered. A filter no entry of the loaded file has a
  value for (a list built before the filter existed) is not drawn and not held, so
  `startsOnHere` cannot empty the list; "All" is the state of a filter not drawn. _(#458)_
- **QUEST-40** A Ref section and a Ref entry may each carry a `when` (a condition), drawn only
  while it holds: unmet, the entry or section is left out (a section left with no entry goes with
  it) and out of every count. Unlike `revealWhen`, a spoiler setting never changes it: it says
  which variant of a game an entry belongs to (Doom's How to Play in a Freedoom game), not how
  safe it is to show. _(#243, sdk, the pack-boundary lens on DOOMREF-04)_
- **QUEST-41** With no live state, or a `when` that reads unknown, the entry or section is drawn,
  as a Ref without `when` is today (and as an unknown checklist `when` is drawn, ITEMS-43): only a
  definite unmet leaves it out. _(#243)_
- **QUEST-42** A `when` naming something the pack doesn't declare is reported by the pack check,
  on a section and on an entry. _(#243)_
- **QUEST-43** The Ref page draws what `when` leaves: a section or entry whose `when` is unmet is
  not on the page. _(#243)_
- **QUEST-44** A pack whose every Ref section a `when` leaves out offers no Reference page or tab
  (with no state read, the page is offered as before). _(#243)_
- **QUEST-45** An item named only by a Ref entry that `when` leaves out is not counted as shown
  there: the Items list draws it (with no state read, as before). _(#243)_
- **QUEST-46** `referenceNow` returns new sections and leaves the pack's own untouched. _(#243)_
- **QUEST-47** Inventory reads the same entries: a slot's detail takes the first item guide or Ref
  entry naming its item whose `when` is not unmet, and an entry a `when` leaves out takes no
  part in it (a `when` on an item guide entry holds as on a Ref entry). _(#243)_
- **QUEST-97** Two item guide entries may name one item when every one of them has a `when`: the
  slot's detail takes the first whose `when` is not unmet (QUEST-47), so a randomizer's pack keeps
  one entry for each way the item can be had. The pack check still reports "duplicate item guide
  item id" for two entries naming one item when any of them has no `when` (none, or one with and
  one without), and for three where one lacks it. _(#642: a randomizer player's pack hid whole
  entries because two entries for one item were refused)_

## Filters on a Ref section written in the catalogue (#490)

- **QUEST-60** A Ref section of the catalogue (`catalogue.reference`) may name `filters`, by the
  same schema and limits as the enemy list's (QUEST-20), and each of its entries may say which
  choices of which filters it is in (`filters`, as QUEST-21). A pack keeps one list, with a
  "Bosses" choice, in place of two sections. A section that names none reads as before. _(#490,
  the maintainer, 2026-12-24: "how about a filter under enemies instead")_
- **QUEST-61** The schema refuses a section whose filters repeat an id, whose "start here" filter
  has no choice naming a place, or whose entry names a filter or a choice the section doesn't
  declare, or names filters when the section declares none; the message names the entry.
- **QUEST-62** A Ref section with filters draws, above its rows, the same chips (buttons only, no search box) as
  the enemy list (QUEST-23), from the same component, and narrows its rows the same way; when
  nothing is left it says which filters are on.
- **QUEST-63** The chips follow the spoiler rules of QUEST-24: below "Everything", a choice whose
  `revealWhen` is not met is not offered. While a choice is held the "?" rows are left
  out, as in the enemy list, so a chip never says how many hidden entries are in it; a chip
  exists only for what a shown row is in; and "Nothing matches" is said when no shown row is left.

## Filters on a phone, and a place held on its own (#523)

- **QUEST-64** On a phone (600 px wide or less) the chips take one line: the row
  scrolls sideways instead of wrapping, and the choice held is scrolled into view. Tablets and
  wider screens wrap as before. Both the enemy list and a Ref section with filters. _(#523)_
- **QUEST-65** The place held because its filter "starts here" (the player's own place, never tapped)
  is held only until the first tap of any chip, "All" included. So tapping "Bosses" in a place with
  no boss lists the bosses, not "Nothing matches". The enemy list and a Ref section with filters read
  the same rule. _(#523; one chip at a time since 2026-12-26: QUEST-23)_
- **QUEST-66** The enemy list and a Ref section with filters draw no search box, only the chips
  (#523, the maintainer). This replaces the search the criteria QUEST-23, 24, 62 and 63 once
  named. _(#523)_

## Ref's enemies as a grid of pictures (#533)

- **QUEST-80** Ref's list of enemies, in every game, is a grid of pictures (QUEST-11) with the name
  beneath each, as many columns as fit (about four on a phone); a long name takes two lines and
  breaks between words. A held-back enemy draws no picture, as QUEST-10 says. _(#533, the
  maintainer, 2026-12-25: "that layout for enemies looks much better than the rest")_
- **QUEST-81** The facts of the tapped picture open right under the row it is in, as a full-width
  row of the grid: the rows below move down, never the end of the list, never off screen. A mark
  on the top edge points at the picture they belong to.
- **QUEST-82** Tapping the open picture again closes the facts; tapping another moves them there;
  one is open at a time (QUEST-17).
- **QUEST-83** The tapped picture stays where it was under the finger: when closing or moving the
  facts changes the height above it, the page scrolls by how far the picture moved.
- **QUEST-84** An enemy with no picture built or none given is a tile with its name alone, never
  a broken picture.
- **QUEST-85** A list in which no shown enemy has a picture built stays the one-column list of
  QUEST-19's rows.
- **QUEST-86** The arrow keys move over the grid's pictures, Enter opens the focused one, Escape
  closes the facts and returns to the picture they belonged to.
- **QUEST-87** In the grid, an enemy the spoiler level holds back at level 2 is a "?" tile of the
  same size, in its place, with no name and no picture; tapping it opens, under its row as
  QUEST-81 says, the "?" and its Reveal, and once revealed it is drawn as any other. It is left
  out while a chip is held (QUEST-63), and at level 1 the list is as QUEST-10
  says: the met, and "More not met yet". The counts of QUEST-10 stay.
- **QUEST-88** A slot section opens the details of a tapped slot as the enemy grid does (QUEST-81,
  QUEST-83): a full-width row of the grid right under the tapped slot's row, a mark pointing at
  the slot, the slot staying where it was; the "?" slot's Reveal opens there too. Both grids draw
  the row with one component. (Its detail was below the whole grid until #533.)
- **QUEST-89** Nothing of a held-back enemy or slot reaches the page's markup: a "?" tile, its
  details and a "?" slot carry no name, no actor key (the name's slug) and no entry id in any
  attribute, id or class, closed or open; they are named by their place in the grid. A slot
  grid's details follow the columns the browser drew, as the enemy grid's do (QUEST-88). A name
  of up to three lines is drawn whole under its picture, with an ellipsis after that.
- **QUEST-90** A tile's name breaks at the tile's edge when one word is wider than the tile, as a
  slot's name does, and ends in an ellipsis past three lines: never clipped with no sign.
- **QUEST-91** The opened card names the enemy at its top, so a name cut on a small tile can be
  read by touch; a "?" tile's card names nobody (QUEST-89).
- **QUEST-92** On a wide screen (an iPad) a tile is about 130px, six or seven across, as Blasphemous
  draws its enemies; a phone stays about four across. The details follow the columns drawn.
- **QUEST-102** In Ref's grid of enemies a picture never touches its tile's frame: the frame keeps
  a margin of 7% of its width on all four sides, and the picture is fitted within what is left,
  whatever the game, the picture's shape (wide, tall, square) and the screen. The margin belongs to
  the grid's frame, so the small picture beside an enemy's row and the picture on the map's card are
  drawn as before. The frame is as wide as its tile and no wider (it used to stick out by its own
  padding and border). The picture itself is drawn smaller, about 51 px instead of 58 on a phone,
  with no minimum: an accepted consequence of the 7%. _(#790: Castlevania's Warg and Dracula looked
  cropped; tools/ui-check-actor-tiles.mjs)_
- **QUEST-93** The tick or ring, and the unknown mark, sit on the picture's top right corner at
  every width, never beside the name: full size and about 8px in from the tile's top right corner
  on a wide tile, small on a phone (QUEST-95). The name is centred on its own line; the open tile
  is outlined strongly, over its whole height. _(Changed 2026-12-26, the maintainer: "on the
  enemies under ipad, I want that tick in the top right of the card, like on the phone variant";
  it was "sits with the name, never over the picture's corner".)_
- **QUEST-94** Where "?" tiles show what is kept back, "Not met yet: N" is not said again; "Not
  tracked: N" stays, as the tiles do not tell the two apart. The one-column list keeps both.
  With a chip held the "?" tiles stay out (QUEST-63), so an unmet enemy is not marked as in "Bosses".
- **QUEST-95** On a phone (under 700 px) the tick or ring is small (70%) and 6px in on the picture's
  corner, out of the name's line, so an ordinary name stays whole ("Merman" with its tick on one
  line); on a wider screen it is full size and 8px in (QUEST-93).

## A choice that stands for several places (#523)

- **QUEST-98** An actor filter's choice may name `locationIds`, several of the state's
  `locationId`s, besides the one `locationId`; the catalogue is refused when a choice names both,
  or an empty list. A filter that `startsOnHere` is valid when any choice names either. _(#523; sdk,
  with the drawing of QUEST-99 in the same version)_
- **QUEST-99** The list opens on the choice whose `locationId` or any of whose `locationIds` is
  where the player is, and Ref draws the filter among the places as it does a one-place choice.
  _(#523)_
- **QUEST-100** An actor note's drop may name the catalogue item it is (`itemId`, sdk 0.47.0), so the
  core can match it: the drop's `item` text stays what the enemy's card draws ("Crissaegrim,
  rarely") and is never matched by name. Absent, the drop names no item. _(#766)_
- **QUEST-101** An item entry of the guide (`itemGuide`) may carry `droppedBy`, a sentence (sdk 0.47.0): the
  words of its "Dropped by" line while no enemy can be named (ITEMS-93). Both fields are strict
  additions: an older core refuses the file and the pack, so a plugin using either needs the sdk that
  has them. Neither goes to the chat or off the PC. _(#766)_

## Named, but never "met" (#1487)

- **QUEST-103** An actor note may carry `namedWhen` beside or in place of `seenWhen`: the story has come to
  where it lives, which says nothing of a meeting. Below level 3 Ref's list names an actor while either holds,
  with its picture, where it lives and what it drops. One that is named only by `namedWhen` has no tick, no
  ring, no unknown mark and no grey or dashed picture, in the list and on its card. `seenWhen` keeps meaning met.
  _(#1487: three games with no record of a meeting ticked enemies the player may never have seen)_
- **QUEST-104** The tick and the count look only at actors that have `seenWhen`. A list in which none has one
  shows no "met/listed", and where each has a `namedWhen` its title says nothing of "not tracked". A mixed list
  counts those that can be met. An actor with both is counted, and has the tick once met.
- **QUEST-105** An actor whose `namedWhen` does not hold is kept back as an unmet one is (QUEST-10, QUEST-87), a
  "?" tile or a count, but never said to be "not met": "Not met yet" holds only those that can be met (`seenWhen`),
  and the rest are "Still to come: N". At level 1 they are "More still to come" with no number, and a chip whose
  enemies are all of that kind says "Bosses: still to come." A group with nobody in it is not said. _(the lead, 2027-01-01)_
  On the title screen, and before the game's state arrives, neither condition names an actor below level 3,
  and none is counted as met or not met: no badge, no tick, and those kept back are "Not tracked".
- **QUEST-106** One rule in the sdk (`actorNamed`) says whether an actor may be named. Ref's list, the Where line
  of every card (QUEST-13), an item's "Dropped by" (ITEMS-93) and the plugin tests' label check (TEMPLATE-33) ask it.
- **QUEST-108** An actor note may carry `absentUntilNamed`: below level 3, until it may be named (QUEST-106), Ref's
  list has no "?" tile for it, and it is in no count and no line of what is kept back. A chip whose only entries are
  such ones is not offered, nor held by where the player stands; one nobody in the file has stays as it is. Once named,
  and at level 3, it is in its own place as any other. Where that leaves nobody, the list says "No enemies yet." An
  entry with neither `seenWhen` nor `namedWhen` is refused, as nothing would ever name it; where `namesSafe` names
  everybody the field does nothing. A card's "Had" tick (QUEST-12), too, says nothing on the title screen.
  _(#1499: the "?" told how many bosses are still to come, and where)_

## Names under small pictures (#1486)

- **QUEST-107** The name under a picture in a grid (the enemies, a manual's page, a slot of Ref) goes to a new
  line at a space or a hyphen first, then before a capital inside a word ("Shadow / Dog"), after a middle dot or before a bracket. A word still too wide
  for its tile is drawn in smaller letters, down to 8 px (7.5 px on a manual's phone page, REFMAN-43), and only
  then breaks. Checked in the browser, in Chromium and WebKit, at two phones' widths and an iPad's. _(#1486: "Woodpeck / er" on a phone)_
