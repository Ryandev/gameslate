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
  marks only what no longer matters: a finished mission or step, or a step's need once met.
  _(the maintainer, 2026-12-09)_
- **ITEMS-05** Tapping an item opens its details in the page, scrolled into view: where to get
  it as a bold line in the body colour, then what it's for as bullets.
  _(the maintainer, 2026-12-09)_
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
- **ITEMS-12** Items' options offer "Hide items not found yet" (off at first), against spoilers: an
  item not found is an empty slot, with no picture, name or detail to tap. An item whose state
  isn't read keeps its slot. _(the maintainer, 2026-12-10)_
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
