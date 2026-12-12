# Map

- **MAP-01** The place name sits under the floor buttons on the Map page, and on no other page.
  _(the maintainer, 2026-12-09)_
- **MAP-02** Tilting the map into 3D keeps the theme's background; it never turns white.
  _(the maintainer, 2026-12-09)_
- **MAP-03** What's selected on the map (a floor, the 3D button, an option) is marked in the
  theme's selection colours, as on every other page, never in its green.
  _(the maintainer, 2026-12-09)_
- **MAP-04** A game's skin only recolours the map; it never changes the map's layout.
  _(the maintainer, 2026-12-09)_
- **MAP-05** A pin the save says is gone for good (a beaten enemy that won't come back) is not
  drawn. _(the maintainer, 2026-12-09)_
- **MAP-06** Floor buttons show only when a place has more than one floor: a single one switched
  nothing and repeated the place's name. _(the UI checklist the maintainer approved, 2026-12-09;
  found by the review of the map)_
- **MAP-09** With no floor buttons, the place name takes their place in the map's top-left corner,
  beside the tools, wrapping to two lines rather than being cut off; with floor buttons it sits
  under them (MAP-01). The Map shows no status strip (Majora's Mask's clock). _(the maintainer,
  2026-12-10)_
- **MAP-08** A drawn map has no backdrop of its own: only its floors, walls and marks are drawn,
  so the page shows through around them, as on the Zelda and Doom maps. A plugin's `background`
  colour is ignored. _(the maintainer, 2026-12-10: black backgrounds on Super Mario 64's and
  F-Zero X's maps "where it should be clear")_
- **MAP-10** The map's Note and Nudge buttons show their icon and their word. Only on a phone
  held upright (under 520 px wide), where the row is short of room, do they drop to their icons
  alone, wherever the place name sits; their names stay for screen readers. _(the maintainer,
  2026-12-12, design call (l): "use both words and icons, drop to icons only where space is
  limited, e.g. phone portrait"; until then a phone showed icons only when the place name sat in
  the map's corner)_
- **MAP-11** A position the game reads as no number (NaN while it loads, or infinite) is no
  position: the map shows no arrow for that moment, and the arrow comes back with the next real
  position. The rest of that reading (counters, items, the place) still reaches the app, whether
  the plugin was built before this or after, and the plugin's log says so once a game session
  (again only if the plugin logged something else in between), so a position that never reads
  isn't silent. An enemy's or a character's bad number still refuses the reading, loudly. _(the maintainer,
  2026-12-12, design call: "OK"; until then the whole reading was dropped and the arrow froze)_
- **MAP-07** A pin takes taps across 44 px however small it's drawn, and where two pins' tap areas
  overlap, a tap opens the pin nearest it (the maintainer, 2026-12-10).
- **MAP-12** A route goes up and down floors: where a place's floors are joined by stairs or a
  door between them, the route from the player to a spot on another floor takes them, as many
  floor changes as it needs, instead of stopping at the floor's edge or crossing it in a straight
  line. It keeps off a locked door between floors (one needing a small key) while another way is
  open; when the locked one is the only way, it goes through it and says what it needs ("needs a
  small key"). _(the maintainer, 2026-12-12, #13: room-to-room routing over doors for the Zelda
  ports, MM first, respecting locked doors; until then Woodfall Temple's only small-key door and
  both its staircases were dropped)_
- **MAP-13** Each stretch of a route is drawn on its own floor. The map keeps showing the
  player's floor; where the route leaves it, a tag in the route banner's style at the stairs or
  door says where it goes ("Up to Floor 3", "Down to Floor 1", with "· needs a small key" when the
  way is locked), and on the floor it arrives at, a tag says where it came from ("From Floor 2").
  Tapping a tag shows the floor it names, until the player reaches that floor; then the map follows
  their floor again. A stop that names no floor is on the floor whose walk data holds it, for the
  route, the map and the distance readout alike. A route the walk data can't take between floors
  (data that doesn't join them) goes straight and shows the destination's floor, as before.
  _(the maintainer, 2026-12-12, #13; the last three sentences from the review of nav-floors)_
- **MAP-14** A place's walk data that leads to a floor or a room that isn't there, is missing, or
  can't be read is not half-used: the map plans no walking routes there and says so, naming the
  floor as its floor button does: "Walking routes are off on this map: the walk data for Floor 2
  leads to a floor that isn't there. Rebuild the maps in the cog (⚙)." When the PC doesn't answer
  for it (offline, or an error), the map says the walk data couldn't be loaded, not to rebuild, and
  offers Retry. A build whose walk data leads nowhere fails in the cog, naming the floor.
  _(the maintainer, 2026-12-12, #13; fail loud; worded and split by the review of nav-floors)_
