# Items

- **ITEMS-01** Health and magic are a card at the top of the Items page and appear on no other
  page. _(the maintainer, 2026-12-09)_
- **ITEMS-02** The Items page shows no place name. _(the maintainer, 2026-12-09)_
- **ITEMS-03** Held or not is shown without words: a slot you don't have is greyed (its picture,
  or its name when there's no picture), one you have is in full colour with no ring round it; a
  detail or a list row marks held with a tick and not held with a dashed empty ring. No visible
  words for it: no "Found", "Not found", "Missing", "Collected", "Uncollected", "Not yet" or "Done"
  (a screen reader's label may say it, and says "Missing" for one you don't have: the maintainer,
  2026-12-12). _(the maintainer, 2026-12-09; the ring dropped 2026-12-11: "why not
  grey out if you don't have it instead?")_
- **ITEMS-04** Items, equipment and reference entries are never struck through. Strike-through
  marks only what no longer matters: a finished mission or step, or a step's need once met. A
  checklist's found row is ticked, not struck through, and like a slot grid it is in full colour
  while a row not found yet is greyed: the checklist sits on the Items page, so it reads like the
  grids, not like a to-do list. _(the maintainer, 2026-12-09; the checklist's struck rows found in
  review, 2026-12-12; "keep it like the item grid, as its on the item page itself", 2026-12-12)_
- **ITEMS-05** Tapping an item opens its details in the page, scrolled into view: where to get
  it, then what it's for as bullets. _(the maintainer, 2026-12-09)_ Amended 2026-12-16: where to
  get it is no longer a bold sentence but the labelled lines of ITEMS-34. _(the maintainer, on
  the design call's item details: "Looks better, but I'd split per reward line and lead with count under gold skulltulas '20 - stone of agony\n30 - bigger wallet' or something like that otherwise sounds good go for it")_
- **ITEMS-06** Item and quest slots are round (wide ones rounded cards) and don't overlap, in
  Chrome and in Safari at iPad size, with the icon inset inside the slot.
  _(the maintainer, 2026-12-09)_
- **ITEMS-07** A checklist's "N still to find" counts only rows known to be missing; a row the
  game doesn't report is "not tracked", so 4/4 never shows "1 still to find".
  _(the maintainer, 2026-12-09)_
- **ITEMS-08** A counter opens its checklist only once that checklist's entries have loaded,
  never as an empty 0/0. _(2026-12-09)_
- **ITEMS-09** The age or form isn't repeated on Items when the status strip already says it.
  _(the maintainer, 2026-12-09)_
- **ITEMS-11** A row of slots shorter than its grid is centred, each slot the size a full row's
  would be, neither leaving empty columns on its right nor growing to fill them (Quest Items' two
  cards under the Spiritual Stones' three). _(the maintainer, 2026-12-10)_
- **ITEMS-13** A counter card that opens a checklist (Bottles, Pieces of Heart) has its arrow in
  its label's row, centred under its icon, not in the card's corner. _(the maintainer, 2026-12-10,
  from the arrow-under mockup)_
- **ITEMS-14** A counter whose value isn't read shows its icon greyed, as a counter at zero does:
  in full colour the picture reads as a value (F-Zero X's "1ST" on an untracked Place card).
  _(UI review, 2026-12-11, of the icons built from the player's ROMs; fail-loud: unknown is no
  value)_
- **ITEMS-15** Counter cards side by side line their values up, whether or not a card has an icon.
  _(UI review, 2026-12-11: an icon pushed its card's "Not tracked" 4 px below its neighbour's)_
- **ITEMS-10** On a wide screen (an iPad) item and quest slots stop growing at an icon's useful
  size (96 px, 160 px for a wide slot) and the row centres, rather than stretching to fill the
  column. _(the maintainer, 2026-12-10)_
- **ITEMS-16** Items' own list ("Gear", ITEMS-18) leaves out what another part of the guide
  already shows: a slot grid's items, a reference entry that names its item (Quest's spiritual
  stones), and the items a reference entry is revealed by. Found 2026-12-11 by a mockup: Ocarina
  of Time's three stones showed on Quest and again under Items.
- **ITEMS-17** An item slot on a game's page is filled opaque, so a name on it reads at 4.5:1
  against the theme's surface, as the theme test holds. Found 2026-12-11 by a UI review of the 28
  N64 themes: with 18% of the page let through, 11 fell under 4.5:1 (Paper Mario 3.57).
- **ITEMS-18** Items' own list of what the game reports is headed "Gear", and its option says
  the same: the gear you carry, under a short word. _(the maintainer, 2026-12-11: "Equipment &
  Items" repeated the page's "Items" title)_
- **ITEMS-20** A picture section's title (Pilot, Weapons, Quest Status) is written inside its
  card, at its top, as a Missions section's is (MISSIONS-11), not above it. _(the maintainer,
  2026-12-12, design call (t): "move inside, like Missions"; every game)_
- **ITEMS-19** A grid of choices, one of them current (Mario Golf's golfer on the tee, F-Zero X's
  pilot), isn't counted like a collection: no "1/18", the others drawn plain in full colour, the
  one chosen marked. _(the maintainer, 2026-12-11, call (n): "agreed")_
- **ITEMS-21** At spoiler level 1 (SPOILERS-09; until 2026-12-16 Items' "Hide items not found
  yet", ITEMS-12, retired), a collectible checklist (Gold Skulltulas, Pieces of Heart) names only
  what's found and what isn't read: what's known not to be found leaves the list, said under it as
  "More not found yet" with no number (2026-12-16; it was "3 more not found yet"), never named, nor its
  place's heading when nothing there is left to show. The sheet's header and a place's heading
  say how many are found, with no total ("1 collected", "You are here · 1"; SPOILERS-09,
  2026-12-16); at levels 2 and 3 they count the whole set, and a place all its rows, hidden ones
  included ("You are here · 1/3"). Both count as a slot grid
  (ITEMS-25) and a Missions section (MISSIONS-17) do: over the rows whose state is read, the
  unread ones said aside ("1/2 collected · 2" and the unknown mark), or the unknown mark alone
  when none is read; never "1/4" with two unread rows in the total. A row the game doesn't
  report stays as it is (the unknown mark): unknown is never counted as not found. Below level 3,
  or with "Hide items found" on, the sheet's own Missing/All filter isn't offered; it lists what
  they leave. "Hide items found" is offered on a game with a checklist and no slot grid too. _(the maintainer,
  2026-12-10: "another option to hide missions not visible (aka not active/not-done) (Avoid
  spoilers). Same for items too"; ITEMS-12 had covered slot grids only; place counts from the
  review, 2026-12-12; unread rows out of the total, the maintainer, 2026-12-15: "A design rule
  should be consistency where possible")_
- **ITEMS-22** Items' options offer "Hide items found" (off at first), apart from the spoiler
  level (SPOILERS-01): a found or held slot leaves its grid, and a found row leaves its
  checklist. A section's count stays the whole set's ("4/6"), not of the slots left showing, and
  a place's heading on a checklist counts all its rows (ITEMS-21). A grid with nothing left to
  show is gone, as a Missions section is (MISSIONS-19). A pick-one grid (ITEMS-19) is choices,
  not a collection, and keeps every slot. A slot or row the game doesn't report stays. The "Gear"
  list (what you carry, ITEMS-18) and the counter cards are not affected. _(the maintainer,
  2026-12-10: "I want the option to hide completed missions … Same for items too"; Gear and
  counters, and the found grid gone, from the review, 2026-12-12)_
- **ITEMS-23** An upgrade chain (The Wind Waker's Picto Box and Deluxe Picto Box, a sword's
  stages, a wallet's sizes) takes one slot in its grid and counts once: the latest stage held, in
  full colour, or the first stage greyed when none is held. _(the lead, 2026-12-15, from The Wind
  Waker's pack: its menu draws one picture in the chain's place, and the pack had to fake it with
  a slot per stage and an extra flag)_
- **ITEMS-24** A chain is "not tracked", never greyed as missing, while a stage that would decide
  it isn't read: with the inventory unread (a menu, a stage loading) it shows its first stage; with
  a later stage the game's pack can't read, the latest stage known held (a held bow may already be
  the Light Arrows), and the grid's count takes it as held, since some stage of it is.
  _(the lead, 2026-12-15, The Wind Waker; fail-loud: unknown is not false)_
- **ITEMS-25** An item the game's pack doesn't read while it reads the rest (The Wind Waker's
  Hero's Shield, which no menu confirmed) is "not tracked": on its slot, never greyed as missing;
  outside the grid's count, which says how many it leaves out ("1/1 · 1" and the unknown mark,
  ITEMS-30); and never
  offered in chat as an item to go and get. _(the lead, 2026-12-15, The Wind Waker; fail-loud)_
- **ITEMS-27** A checklist entry may say where it is (`where`) and which items it takes
  (`needItems`, catalogue ids, each shown held or not as Ref's needs are), so a row says how to
  get it rather than "No requirement data for this one". An unknown item id fails the pack
  contract. _(the maintainer, 2026-12-15: the figurines' rows mostly said "No requirement data";
  "list if they have the items at a stage to collect it, like MM does")_
- **ITEMS-28** A checklist entry with a picture (`icon`) shows it in colour once collected and
  dimmed while missing; while not tracked it is drawn as a slot grid draws "not tracked" (grey in
  a dashed frame), never as missing. _(the maintainer, 2026-12-15: "could we have the enemy grayed out, and then
  in colour after completing it?")_
- **ITEMS-29** A checklist row's mark on the left is a picture where there is one: the entry's
  own (`icon`) alone, with no dot; else the set's picture (`icon`), each in colour once collected,
  dimmed while missing and drawn as a slot grid draws not tracked. In a list where any entry or
  the set has a picture, an entry with none gets the same square frame, drawn in every state,
  with a small quiet question mark in it, dimmed while missing and dashed while not tracked; the dot only in a list with no
  pictures at all: filled once collected, an empty ring while missing, and the unknown mark
  (ITEMS-30) itself while not tracked, never a dashed ring of its own. On the right, a collected row shows the green tick Missions gives a done step, a row
  not tracked the unknown mark (ITEMS-30), and a missing row nothing. _(the maintainer,
  2026-12-15: "Instead of a dotted circle use the heart graphic but grey/colour it based on
  state … use the green tick (like missions) on the right when done … drop the dotted circle if
  you have a graphic to show"; the frame for an entry with no picture, the maintainer,
  2026-12-15: "I want the same consistent outline the square one, but for the model, just put a
  question mark")_
- **ITEMS-30** Not tracked is shown everywhere by one generic picture, a question mark in a
  dashed ring, never the words "Not tracked": a count's unread part is "10/19 · 2" and the mark,
  an unread counter's value is the mark, a row's or a detail's state is the mark alone. It is
  drawn in the quiet ink, never as missing is (dimmed), and says "Not tracked" to a screen reader
  and on a long press. _(the maintainer, 2026-12-15: "can we use an icon instead of 'Not
  tracked' everywhere (a generic icon, not zelda specific to denote missing)"; it stands for
  unknown, which is not missing, `fail-loud.md`)_
- **ITEMS-31** A slot whose item has a picture built shows the picture in every state (held,
  missing, not tracked, chosen or not), never its short label ("Btl"); the short label is
  written only while the item has no picture or it isn't built yet. _(the maintainer,
  2026-12-15: "the bottle graphic icons under inventory just show 'Btl' again use an icon when
  you have one")_
- **ITEMS-32** An opened checklist row gives each of its facts on a line of its own, under a
  small label: **Where** (where it is and how to get in), **Needs** (the items it takes, each
  held or not, and any other requirement) and **Reward** (what getting it gives beyond the thing
  itself), always in that order. A fact the pack doesn't give has no line, and a row with none
  of them shows no facts and no "no data" line in their place. Needs is labelled the same, in the quiet
  ink, wherever it is drawn (a Ref entry, an item's detail, a walkthrough step). A pack's `where` or `reward` with
  no words in it fails the pack contract. _(the maintainer, 2026-12-16: "I think the great
  fairies text needs a split between Where: & Reward: & I think this split applies to alot,
  like tingle statues, treasure charts")_
- **ITEMS-33** A checklist whose set names the counter that totals it shows that counter's count
  in its header, as Inventory shows it, whenever the state reads the counter; its rows keep their
  own marks. The counter can know more than the rows: a save that counts two fairies giving the
  same upgrade but can't say which one gave it counts one, while both rows stay not tracked.
  With the counter unread, the header counts the rows (ITEMS-21). _(the maintainer, 2026-12-16:
  The Wind Waker's Great Fairies "shows 6/7 on inventory, on the popup shows 5/5 collected")_
- **ITEMS-34** An item's details give its facts as an opened checklist row does (ITEMS-32), by
  the same lines: **Where**, **Needs** (the pack's needs text, then the items, each held or not)
  and **Reward**, each under its small label, in that order, then what it's for as bullets. A
  fact the pack doesn't give has no line, and there is no placeholder. A pack still on the older
  fields (a where sentence alone) shows it as the labelled Where line. A where or needs text with
  no words fails the pack contract. _(the maintainer, 2026-12-16, design call 1: "otherwise
  sounds good go for it")_
- **ITEMS-35** A reward given in tiers is drawn as one line a tier under the Reward label, the
  count first: "10 · A bigger wallet", then "20 · Stone of Agony", in rising count. It is drawn
  so wherever a reward is: a checklist row, an item's details, a Ref entry. A tier with no words,
  counts that don't rise or a count given twice fail the pack contract. _(the maintainer,
  2026-12-16: "Looks better, but I'd split per reward line and lead with count under gold skulltulas '20 - stone of agony\n30 - bigger wallet' or something like that otherwise sounds good go for it")_
- **ITEMS-26** A count the Inventory tab would show twice (in the counter row and a section, in
  two sections, or health or magic in a section as well as the vitals bar) is a warning in the
  plugin's `validate`, never a failure: existing packs are flagged, not broken (the maintainer,
  2026-12-15: "any existing issues, just flag as a warning", after The Wind Waker showed its
  Triforce three times and its hearts and magic twice).
- **ITEMS-36** On the page, a slot whose item isn't held looks missing, picture or not: it is the
  empty place sunk in the page that a slot not found yet is (design rule 8), with its greyed
  picture or its name in the page's ink in it; only a held slot is the filled disc. _(2026-12-16:
  a revealed Deku Stick with no picture, drawn as its name on the filled disc beside held items,
  read as held: design rules 2 and 6)_
- **ITEMS-37** A `percent` counter shows the digits after the point its pack asks for
  (`decimals`, 0 to 3; none by default): Symphony of the Night's 200.6% is a value of 2006 and a
  max of 1000 with `decimals: 1`. `decimals` on a counter that isn't a percent fails the pack
  contract. _(mabelguide-ps1's Castlevania: Symphony of the Night, 2026-12-16: it showed "200")_
- **ITEMS-38** The counter row draws a `percent` or `duration` counter as its Items card does
  ("200.6%", 1'23"456), not as a two-digit count; one its card can't show yet (a percent whose
  maximum isn't read, or is 0) is left out, and one its format can't show says "Pack error", never
  greyed as an empty count. _(mabelguide-ps1's
  Symphony of the Night, 2026-12-17: its Map % cell, moved to a percent of tenths, would have read
  "2006")_
- **ITEMS-78** A `duration` of an hour or more reads in hours, "7h 29m 03s", on the Items card,
  the counter row and in chip text (`{counter:id}`); the milliseconds are left off, since they
  are noise at that length. Under an hour keeps 1'23"456 (ITEMS-38), and a time below zero keeps
  its sign (ITEMS-40: -2h 00m 00s). _(#565, item 7: "449'03\"200" for about 7.5 hours)_
- **ITEMS-99** A counter of format `playtime` (whole milliseconds of time played) reads without
  the milliseconds, on the Items card, the counter row and in chip text (`{counter:id}`): "42s"
  under a minute, "8m 31s" under an hour, "2h 24m 58s" from an hour, the parts after the first two
  digits, cut and never rounded up (59 999 ms is "59s"), a time below zero keeping its sign. A
  value that isn't whole milliseconds is a "Pack error", as for `duration`; a `playtime` opens no
  checklist. `duration` is unchanged: race times keep their milliseconds. A core older than the sdk
  that names `playtime` refuses the pack, as for any format it doesn't know, so a plugin using it
  declares `minSdk`. _(#786: Castlevania's Play Time read 8'31"983 in its first hour)_
- **ITEMS-39** The counter row's "Pack error" is drawn as the Items card draws it: in the error
  colour, readable on the game's own surface (4.5:1), smaller than a count, with the pack's fault
  (which counter, which value) on hover and on a line under it (ITEMS-46).
  _(the lead's follow-up to ITEMS-38, 2026-12-17: the row's "Pack error" was in the count's own
  ink)_
- **ITEMS-40** A hacked save's health, magic and times are shown as the game holds them: the
  vitals card says "250%" (its bar full) or "-25%" (its bar empty), and a time below zero reads
  -0'01"000, never "Pack error"; a mission's count past its target reads as held (53/10), its bar
  full. _(the maintainer, 2026-12-17: "if they have stats above 999 show
  it"; `.claude/rules/fail-loud.md`, "The game's own value")_
- **ITEMS-41** A counter card on Items, and a cell of its counter row, opens a checklist when its
  pack says which (design rule 12): the one the counter names (`opens: { checklist }`), else the
  set that names it as its `counter`, once that set's entries have loaded (ITEMS-08). Several
  counters may open one list: Rooms Explored, Rooms Explored Here and the map's percentage all
  open the rooms. An `opens` naming no set fails the pack contract. _(the maintainer,
  2026-12-17: "The 'Rooms Explored' would be handy if you could tap this & it tell you what rooms
  have not been explored?")_
- **ITEMS-42** A count toward a whole that opens nothing is flagged: a counter Items draws (a
  card or a counter row cell) with a maximum, that isn't a vital (`role`), a time
  (`duration`) or a quantity held (`amount: true`: hearts, ammo, money, a level, or where the
  player stands now, as a race's place and lap), and opens no checklist, is a warning in the
  plugin's `validate` (`progressCountProblems`), a refusal from ITEMS-80 on;
  a new plugin's pack test asserts there are none. An `amount` naming `opens` fails the pack
  contract. _(the maintainer, 2026-12-17, as ITEMS-41; existing packs flagged, not broken, as
  ITEMS-26: on 2026-12-17, 37 packs of the pinned plugins had some, Symphony of the Night's
  seven among them before its own change)_
- **ITEMS-80** ITEMS-42 covers a counter with `role: 'keys'` (Small Keys): only the vitals
  (`health`, `magic`, `armor`) are passed over for their `role`. `mabel-plugin validate`
  refuses a count that opens nothing (a problem, exit 1) once `PROGRESS_COUNTS_REFUSED` is
  switched on, which waits until every pinned plugin passes; until then it is the warning it was,
  which names each counter. The template's pack test asserts none, with no list of allowed ones.
  _(the maintainer, 2026-12-25, #610: Small Keys opened nothing, and a plugin's test kept four
  allowed exceptions for months)_
- **ITEMS-81** A slot grid may say `count: false`: it has no total (Ocarina's "Carrying now",
  what is in hand, not a set to fill), so its heading shows no "2/2" or "1/1", and its slots are
  drawn as they are. Without it the grid counts, as before; a pick-one grid (ITEMS-19) still
  shows none. Needs sdk 0.40.0: a plugin using it requires that version in `minSdk`.
  _(#568 item 4; #655 item 4)_
- **ITEMS-43** A checklist row may belong to its list only while a condition holds (`when`): unmet,
  it is left out of the list and every count; unknown, it is drawn not tracked and counted aside
  (ITEMS-21). Symphony of the Night's second castle's rooms join the rooms list once it opens, so
  the list never counts rooms the game doesn't. _(the lead, 2026-12-17, for ITEMS-41: SOTN-04
  counts rooms against the first castle until the second opens)_
- **ITEMS-44** A set of hundreds (`rows: 'left'`, a castle's rooms) lists only what's left: its
  found rows aren't named, each place's heading still counts them ("12/40"), and it offers no
  Missing / All filter, only the "N still to find" line. At spoiler level 2, what it keeps back
  is a count under "Not found yet", not a "?" row each with its own Reveal, and a kept row not
  read is counted under "Not tracked", never as not found; at level 1 it is "More not found yet"
  with no number, as any list's is. _(the lead, 2026-12-17, for ITEMS-41: 900 "?"
  rows, or 900 ticked rooms, would bury the rooms still to explore)_
- **ITEMS-45** In a list whose rows are places on the map (MAP-29), a row's main action is the
  map: the whole row opens it on that place (MAP-30), the map's glyph before its state mark
  (the tick stays last); a row with facts (Where, Needs, Reward) opens them as any row does,
  "Map" among its actions. Each place's heading says how many are left there ("27 left · Map")
  and opens the map on them; rows not read are counted aside with the unknown mark (all of them,
  the mark alone), at "Only what I've found" a place with rows kept back says "More left", no
  number, and a place with nothing to show keeps the plain heading. _(the maintainer, 2026-12-17: "the unexplored rooms, column 48, row 18 isnt that
  helpful")_
- **ITEMS-46** A "Pack error", on an Items card (a counters section) and in the counter row
  alike, says why on a line of its own at the foot of the card, under the value and its label (so
  the label stays beside its value), always shown: small, in the muted ink, readable on the card
  (4.5:1), wrapping inside the card on a phone however long the reason; the hover title stays. The reason is the plugin's text, so it is shown on the page only: nothing a
  problem report or a page problem is built from can reach it (REPORTS-01, REPORTS-18).
  The line says what is wrong with the value ("1.5 isn't whole milliseconds"), not the
  counter's id: the card's label names the counter, and the id stays in the hover title for
  the pack's author. A card that opens a checklist, named for a screen reader by its checklist,
  is described by its "Pack error" and the line. A card beside a taller one keeps its count and
  label at its top, as its neighbours do. The offline check measures the line on the
  counter row's card and on an Items card, plain and opening a checklist.
  _(review notes, #40)_
  _(the maintainer, 2026-12-17, asked whether a Pack error should explain itself on a phone, a
  line underneath or tap to see: "1, a line underneath")_
- **ITEMS-47** A picture the player's files built (an item's, a counter's, a Ref entry's, a pin's
  token, the logo and tab icons) is asked for in the game's own image format, PNG or WebP, as its
  asset index records it: a game whose pictures are PNG shows them as one whose pictures are WebP
  does. _(mabelguide-idtech1#9, 2026-12-18: Doom's pictures, built as PNG like its textures, would
  have been asked for as WebP and shown nothing)_
- **ITEMS-48** A checklist row whose entry names a map pin (`pinId`) that is on the map the
  player is on opens it, as Ref's "Show on map" does: the whole row, when it has no facts (the
  map's glyph before its state mark, the tick last), shuts the sheet and opens the map routed to
  that pin; a row with facts (Where, Needs, Reward) opens them as any row does, "Show on map"
  among its actions. A row with no pin stays a plain row, opening its facts and "Ask in Chat"
  only. _(#277; mabelguide/mabelguide-n64#3, item 2: Super Mario 64's Stars, one row per pinned star)_
- **ITEMS-49** A row still masked as "?" (SPOILERS-09) opens no pin: the "?" row has its Reveal
  and nothing else, no name, no place and no way to the map, until it is revealed. _(#277: a
  row's route would name where the star is)_
- **ITEMS-50** A row whose pin isn't on the map the player is on, because its place is another or
  because that place's map isn't built, says what Ref's pin action says, "On the map in
  <place>", among its facts and actions, and opens no map; with no place named, or the player in
  that place, it says nothing (the pin isn't on the map to show). _(#277: wording and rule of
  Ref's `PinAction`)_
- **ITEMS-51** In a place of several floors or areas, a row's "Show on map" routes to the pin on
  the floor that holds it: the stop names that floor, so the route, the map and the distance
  readout place it there whether or not the walk graphs have loaded. A map the row opens shows
  that floor; a map already open (a second screen) keeps the player's floor and says where the
  route goes by its tags (MAP-13, MAP-602). _(#277)_
- **ITEMS-75** A walkthrough or NEXT step, Ref entry or checklist row whose pin is on the map of
  another place (a place the grey text "On the map in <place>", ITEMS-50, would name, whether or
  not the player has been there) shows a "Show on map" button in its place. A place with no map,
  or no pin of that id on its map, keeps the grey text and has no button. _(#565 item 4, #289:
  ITEMS-52 built; the lead's decision, awaiting the maintainer's)_
- **ITEMS-76** The button opens the Map on that place, on the floor that holds the pin (not the
  map's first), with the pin centred and highlighted (the spotlight, MAP-13) and the highlight
  staying lit, whatever place the player is in, as a tab for that place (MAP-310), and draws no route; no message that clears the
  player's own route or spotlight is sent to other screens, since the daemon's echo of one would
  put the highlight out. What the Map draws of that place follows the spoiler setting as always
  (unexplored rooms grey, "?" pins). The same button on a pin of the player's own map is
  unchanged (ITEMS-48). _(#565 item 4)_
- **ITEMS-77** The place's map is read for the place it is: its pins, floors and objectives,
  not the player's. _(#565 item 4)_
- **ITEMS-79** A checklist row's "Show on map" shuts the list over the Map whichever place its pin
  is in: the player's own (ITEMS-48) or another's (ITEMS-75), whose map is then in view. _(#614)_
- **ITEMS-102** A walkthrough or NEXT step, Ref entry or checklist row whose pin has a stand-in on
  another map (a pin there whose `goal` names the step's place and pin, MAP-420) is pointed at that
  stand-in: where the stand-in is on the map being shown, "Show on map" routes to it; on another
  place's map the player may open, the button opens it (ITEMS-75); on one they may not, the grey
  text names that map ("On the map in <the map the stand-in is on>"), not the step's own place.
  A step whose own pin is on the map shown, or on its own place's map, is unchanged. A stand-in
  drawn only while Next is its goal (MAP-421) counts only then. _(#1032 item 2: "On the map in
  Guardia Castle" for a ring on the world map)_ Held by: `widgets/PinRing.test.tsx`
  (the Walkthrough step and the checklist row, through the real guide context).
- **ITEMS-53** When the pack draws its own inventory (slot grids or counter cards on the page),
  a "Gear" list that is read and empty, or empty once what the grids show is left out
  (ITEMS-16), is left out of the page: no "Gear: 0 items" and "No gear recorded yet." under a
  full inventory. A list the game isn't reporting still says "Not tracked", and a page with no
  pack inventory still says "No gear recorded yet." _(#328, Demon's Souls pack work)_
- **ITEMS-54** With no inventory read at all, a slot whose item or `when` is unknown is drawn not
  tracked (dashed, "?" count), never as held and never as missing; an unknown slot is never
  hidden, since hiding it would read as "not there" (fail-loud: unknown is not false). A slot whose
  `when` is known to be unmet (a place the player isn't in) is still left out, as it is with an
  inventory read. _(#328 reported such
  slots drawn as if carried; not reproduced, this is the behaviour as it stands)_

- **ITEMS-64** A pack may say a checklist set's names are no spoiler (`CollectibleSet.namesSafe`, as
  `actorNotes.reference.namesSafe` does for actors, QUEST-14): its rows are named at every
  spoiler level, found or not, where a row with no `revealWhen` is a "?" while not found. The
  set's entries then gate no name, so a mission or Ref title that names one is no
  `spoilerProblems` finding. _(#256: a cup or planet checklist whose names Missions already shows)_
- **ITEMS-74** A `namesSafe` set's rows are named alike on the sheet and on the map's cells (MAP-29),
  and a row's own name never holds it back, even where it is the name of a place not yet visited (a
  planet checklist on a map of planets). A row's own `revealWhen` is ignored. A different place
  heading the row's group, not yet visited, still keeps it back. _(#256)_
- **ITEMS-82** At level 2, a checklist's "?" row whose place the level does not keep back (the same test
  that names a row's heading, SPOILERS-07: the place is not an unseen name, and not the row's own
  name) is drawn under that place's heading, after the place's named rows, with the player's own
  place first; its heading count is unchanged. _(#655 item 1:
  "You are here · 1/5" held one key and the four missing sat in a block at the bottom)_
- **ITEMS-83** A "?" row whose place the level keeps back (SPOILERS-07), that has no place, or whose place is its own
  name stays in the "Not found yet" block at the bottom, with no place named for it. _(#655)_
- **ITEMS-84** A set that lists only what is left (`rows: 'left'`) keeps its per-count form at level 2:
  no "?" row is drawn for it, under a place or apart. _(#655, ITEMS-44)_
- **ITEMS-85** A checklist row may say which other list it opens (`opens: { checklist }`, as a
  counter does, ITEMS-41), so Hearts' "Thirteen from Pieces of Heart" leads to the Pieces of
  Heart list. An `opens` naming no set fails the pack contract. Needs the sdk release that
  carries it: a plugin using it requires that version in `minSdk`. _(#619, from #614)_
- **ITEMS-86** A row with `opens` shows an arrow, and tapping it replaces the sheet with that
  list; a row without `opens` behaves as it did. A row that also has facts (Where, Needs,
  Reward) opens them as any row does, with the list among its actions. _(#619)_
- **ITEMS-87** The opened list has a Back control that returns to the list it came from with its
  Missing / All filter and scroll as they were (the scroll is saved as it moves and put back on
  Back, as a hidden list loses it); Close shuts every list at once. _(#619)_
- **ITEMS-88** Two lists that open each other (A opens B, B opens A) work: opening A from B goes
  back to the A already there, so the lists never pile up. _(#619)_
- **ITEMS-89** A row opens a list only where the player may see that list: a set with a
  `revealWhen` is opened from a row only once its reveal holds (or, with a counter, where its
  counter card is shown, SPOILERS-18), or at level 3; otherwise the row is a plain row with no
  arrow and no title, noun or count of the set. A row that opens a list and is a map place keeps
  its map action beside the arrow. An `opens` naming a list that isn't loaded, from a pack or an
  extractor's file, leaves a plain row. _(#619, review)_
- **ITEMS-90** At level 2 (level 3 has no "?" rows, and a set that only
  counts its left rows has no rows to fold), the "Not found yet" block of "?" rows that no place holds (ITEMS-83) with more
  than 8 rows is one line, "Not found yet" and its count, closed to begin with: a "Show" button on the line
  opens the rows, each with its Reveal and key as before (SPOILERS-51), and "Hide" closes them again.
  With 8 rows or fewer the rows are drawn as before, and a block that falls to 8 (a row revealed) and
  grows to 9 again is closed again. The button's name says what it opens ("Show 9 rows not found
  yet"), it says whether it is open (`aria-expanded`) and names the rows it controls
  (`aria-controls`), and it is at least 44 px high. The count is the one the heading already shows
  at this level, so it names nothing more. _(#568 item 3: 34 Pieces of Heart and 68 Gold Skulltulas
  were the same row over and over)_
- **ITEMS-91** An item guide or Ref entry may carry `pins`, the list a mission's row takes
  (MISSIONS-55), in place of its one `pinId`: its "Show on map" opens the first whose `when` holds
  (one with no `when` only when every one before it reads unmet, as there), so a thing had in two places can point at the one still there. None holds: no button. The item
  being held doesn't take the button away, since another may be left to find; the pack's `when` says.
  An entry giving both `pins` and `pinId` or `locationId` is refused, and one with `pinId` alone is
  drawn as before. _(#744 item 4)_
- **ITEMS-55** Where the pack names its level progress (MAP-116), the vitals strip on Items shows
  the same bar and text as the Map (MAP-123), including "Ready for level 14" (full bar) when 0 is left and the step is still reported, and "Top level" at the cap, after the health and magic meters, as its own
  meter labelled "Level progress". Where its text would run out of the strip (a phone), the strip
  wraps and the bar takes a line of its own; nothing leaves the strip. _(#458, review: "174 to
  level 12" ran off a phone's screen)_

- **ITEMS-92** A slot's count ("×1") sits on a plate of the slot's own colour on a game's page, in every
  theme: it runs over a round slot's edge, and light figures on the pale page could not be read. _(found
  on Castlevania's rings, 2026-12-27)_

- **ITEMS-93** An item's card has a labelled **Dropped by** line, after Where and before Needs, naming
  the enemies that drop it, from the enemy notes built on the player's PC: the actors with a `name`
  whose drops hold that item's id (QUEST-100), in the file's order, each name once, at most four and
  then "+N more", N counting only those that may be named. Below the Everything spoiler level only
  an actor the game says was met is named (the rule of the Ref list, QUEST-10); the unmet are neither
  named nor counted. With none left to name, the line is the entry's `droppedBy` sentence (QUEST-101),
  and with no sentence there is no line. _(#766, the maintainer's design: the names are on the
  player's disc, so the pack can't commit them)_
- **ITEMS-94** A name in the line opens that enemy's entry in the pack's enemy list (the Ref page's
  `actorNotes.reference` section, or the manual's bestiary page): the page goes to Ref, the section
  opens and the entry opens in it. _(#766)_
- **ITEMS-95** A notes file that can't be read, or isn't built yet, is the entry's `droppedBy` sentence
  too, never "nothing drops it". The line and the names in it go nowhere but the screen: the chat
  prompt holds none of it. _(#766)_
- **ITEMS-96** The Dropped by line reads as a tidy wrapped list at any width from 320 px, with no
  commas: each name is a chip drawn as the Needs chips on the same card are (the `guide-need` look,
  the same height), a button where it opens its enemy, with the 44 px touch area invisible around
  it (THEME-05); "+N more" is plain text after them; the chips wrap with 10 px between rows and never
  overlap one another; their invisible touch areas may reach a neighbour's, as the Needs line's do, but a tap
  on a chip's middle or its drawn edges is always that chip; nothing overflows sideways. _(#766 tidy, the lead's
  pick; this also changed ITEMS-93's "and N more" to "+N more"; tools/ui-check-dropped-by.mjs)_
- **ITEMS-97** A name in the Dropped by line opens its enemy whatever area the player stands in: the
  ask holds the explicit "All" chip, so a filter that starts on the player's own area (QUEST-23)
  does not hide an enemy of another area behind "No enemies match". _(#780)_
- **ITEMS-100** A pack whose catalogue lists no items at all has no Gear section on Items while
  the game's inventory is not read: no "Gear" heading, no mark and no "The game isn't reporting
  its items right now." beside health and money that do show. A pack that lists items and gets no
  inventory still says "Not tracked" with that line (ITEMS-53), and so does a page whose pack
  hasn't loaded yet. _(#997 item 2)_
- **ITEMS-101** A checklist row with no place (no registry place, no `locationName`, and a name no
  registry place bears) stands with the other such rows in one block after the places' groups, under
  no heading: its own name is not drawn a second time as a heading. A row named for its place (a
  planet, ITEMS-74) and every list whose rows have places read as before. _(#1115)_
- **ITEMS-98** With the Dropped by line last of an entry's facts and something after them (a place's
  divider, what it is for, notes), at least 10 px lie between the line and what follows it; a facts
  list that ends in Needs, or with nothing after it, gets no extra room. _(#780;
  tools/ui-check-dropped-by.mjs)_
- **ITEMS-103** Every list of things to find (`collectibles`) can be opened: by a counter that an Inventory
  layout draws (a `counters` layout or the counter row: the counter's `opens`, else the set naming it as its
  `counter`), or by a row of a list that can be opened (`opens`, followed through as far as it goes). A
  list nobody can open is named by `unreachableListProblems`, and `mabel-plugin validate` prints it as a
  warning until `UNREACHABLE_LISTS_REFUSED` is switched on, which waits until no pinned plugin has one.
  `validate` also says, for each game, how many lists it looked at and how many can be opened, and
  "no lists" for a game with none. _(#1403: Pikmin 2's treasures were released twice with nothing that
  opened them; seven more lists in other pinned plugins were reported)_
- **ITEMS-104** A game's `missions.collectibles` mark counts only lists that can be opened (ITEMS-103): a
  game whose every list is out of reach counts none. _(#1403)_
- **ITEMS-105** A list of things to find (`collectibles`) may say whose words its rows' facts stand
  under, `factLabels`, one of a closed set: `quest` (the default, and what a list that says nothing
  gets): **Where**, **Needs**, **Reward**; or `thing`: **Where**, **Who can use it** (in the place
  of Needs) and **What it does** (in the place of Reward). The labels are the core's words: a pack
  names the set, never writes a label, and any other value fails the pack contract. The order of the
  lines, and which of them a row has, are as ITEMS-32 says. _(#1334)_
- **ITEMS-106** A tapped tile in Inventory shows, under its name and mark, the facts of the row of the
  item in a list whose set says `factLabels: thing` (ITEMS-105), drawn as that list draws them and
  under the row's own spoiler rules: a row its `revealWhen` keeps back, one its `when` leaves out, or
  one whose place is an area not visited (SPOILERS-07, the place named as the list names it) adds
  nothing to the card. A list that says no `factLabels`, or `quest`, gives the card nothing. The rows
  are the list's own, including those a set loads from a local file; until they have loaded the card
  adds nothing, then it does. A tile that also has a guide entry shows the entry first, and the row
  adds only the lines the entry does not already draw under the same label; an entry its own reveal
  holds back is not drawn, and the row then stands under its own rules alone. With no such row the
  card is as it was. _(#1334; the logic is held by `tile-row-facts.test.ts` and
  `tile-card-facts.test.tsx`; the look waits for a picture)_
- **ITEMS-107** A row of a list may name the item it belongs to, `item` (a catalogue item's id; absent,
  the row's id names it), so a list may hold a row for each stage of one thing. The card takes, of the
  rows of the item, the first in list order that the list shows now (its `when` met and its spoiler
  view `shown`). `validate` refuses an `item` that is no catalogue item, and two rows of one item with
  no `when` at all (they would both apply always); two rows whose conditions overlap are not checked,
  the first wins. _(#1334; `tile-row-facts.test.ts`, `catalogue.test.ts`)_
- **ITEMS-108** In a list whose set says `factLabels: thing`, the alternatives of a row's requirement
  read as a choice, "Ryu or Scias", not in the long form of a quest's Needs; the requirements of one
  alternative stay joined by " · ". The card and the list's opened row say it alike.
  _(#1334; `tile-row-facts.test.ts`)_
- **ITEMS-109** An item's loose `source` line at the foot of its card is left out when a Where line of
  the card (the guide entry's or the list row's) already says the same place, so a Where stands once.
  _(#1334; `tile-card-facts.test.tsx`)_
