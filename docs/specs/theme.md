# Theme: game skins, colours and contrast

- **THEME-01** The app is dark only, with one exception: the pages of Ref's game manual are pale
  paper (REFMAN-22), the bars around them and every other tab staying dark. A game without a
  theme of its own gets the default page and gold. _(the maintainer, 2026-12-09; the exception
  2026-12-25)_
- **THEME-02** Text written on the gold is dark ink at 4.5:1 or better against the gold behind
  it, on every page. _(the maintainer, 2026-12-09)_
- **THEME-03** Pages are a smooth gold gradient, without stripes or texture.
  _(the maintainer, 2026-12-09)_
- **THEME-04** Colours keep one meaning whatever the game: green is done; what's picked or
  current is marked in the theme's selection colours (its accent or its active colour), the same
  everywhere; red is danger; health and magic keep their own colours. The Settings cog, when open, keeps
  Settings' own red whatever the game (SETTINGS-171).
  _(the maintainer, 2026-12-09)_
- **THEME-05** Everything tappable is at least 44 px in both directions. _(2026-12-09)_
- **THEME-06** Counts are in the body font; monospace is only for versions and paths.
  _(the maintainer, 2026-12-09)_
- **THEME-07** The done tick, a mark on its green plate, is at 4.5:1 or better against it, as
  text is. _(UI review, 2026-12-10: white on the green was 3.1:1)_
- **THEME-08** An item's picture stands at 3:1 or better against the slot it sits on (measured on
  the game's pictures' mean brightness): a game whose pictures are dark gets lighter slots, with
  dark names on them that read at 4.5:1, a missing item's greyed name too, in every frame. A
  missing picture is judged against a held one (about 3.8:1 apart for Doom 64), not against the
  slot, and keeps some of its colour, so keys of different colours stay told apart. The game's own
  tab icons in the bar sit on a small chip of the same light colour, behind the icon only; the
  current tab's plate round it is unchanged (SHELL-16). Every other game's slots and bar stay as
  they are. _(the maintainer, 2026-12-12, on Doom 64: "the iconography is dark against a dark
  theme. Lighter tiles to show the icons over it would work better"; the tab icons too, the same
  day)_
- **THEME-09** The phone browser's bar and the installed app's splash are the page's own dark
  background from the first frame (the stock theme's, before any CSS loads), and follow a game's
  theme while it sets its own background. _(found on a Pixel, 2026-12-19: the app's page asked for
  a light cream bar, which could flash light as the dark app opened)_
- **THEME-10** (#1507) A pack's theme may set `equippedRim`, the colour of the rim round the thing in
  use on a slot grid (ITEMS-115). The colour belongs to the game: a theme that sets none gets its own
  accent, never one fixed gold. _(the maintainer, 2027-01-02)_
- **THEME-11** (#1507) The rim is seen: 3:1 against the slot it is drawn in, the one thing it has to be
  told from (the slot's own colour; or, with none, both the surface and the subtle surface, which an
  empty slot is drawn in). It is not
  measured against the card behind the slot, because nothing is drawn outside the slot. `themeProblems`
  refuses a set `equippedRim` that fails it, a gold rim on a gold slot included. The app draws the rim
  in the slot's ink (the theme's ink where it has no slot colours of its own) when the chosen colour, a
  set rim or else the accent, fails. A colour the theme does not set is the app's stock one
  (`STOCK_COLOURS`, held equal to the stylesheet's by a test) and is measured like any other, so no
  game draws a rim nobody measured. _(the maintainer, 2027-01-02; the lead's ruling after the pictures
  showed the accent failing against every real light page)_
