# Game skins: making GameSlate look like the game's own menu

Status: agreed (2026-12-09), being built in the order below. No earlier decision on theming is recorded.

## Where we are

A pack's `theme` (sdk `theme.ts`) recolours the shell, picks a bundled heading font, trims the
cards and puts the game's logo and icons in the header. That is GameSlate with the game's colours:
the layout (tab bar, stacked cards, pills), the frames, the type and the selection marks are all
ours. Nothing on screen is drawn the way the game draws its menu.

## What the game's menu is made of (Ocarina of Time, from SoH's assets)

| Part of the pause menu | Where it is in the player's files |
|---|---|
| Page backgrounds (Select Item, Map, Quest Status, Equipment) | 80×32 IA8 tiles, 15 a page, `icon_item_static` (`gPauseEquipment00Tex`…), drawn by `KaleidoScope_DrawPageSections` |
| Page titles, in the player's language | `icon_item_nes_static` (`gPauseQuestStatus00ENGTex`…) |
| Selection cursor: four corner brackets | `gPauseMenuCursorTopLeftTex` … `BottomRightTex` |
| Item name strip under the page | `gNamePanelLeftTex` / `RightTex`, names in `item_name_static` |
| Dialogue font | `nes_font_static`, 140 16×16 I4 characters; widths in `sFontWidths` (`z_message_PAL.c`) |
| Item and quest icons | `icon_item_static` and friends (already extracted) |

All of it is the game's art: local tier, extracted on the player's PC, never committed
(`data-licensing.md`). What we commit is which texture is which part ("ids commit").

## The proposal: a skin is pack data, drawn by the core

The core learns a few generic pieces of a game menu; each game says, as data in its pack's
`theme`, how its own menu looks. No game's internals reach the core (the ESLint game-id rule and
the pack contract test keep it so).

| Piece | Core (generic, any game) | Pack data (per game) | Plugin's asset code (player's PC) |
|---|---|---|---|
| Page panel | gradient panel, rim, inner line | two panel colours, rim colours | nothing |
| Title plate per tab | plate between side plates, dots | a title per tab, in our words | or: the game's title images, extracted |
| Cursor | four corner brackets round the picked slot | colour, or four corner image ids | the corner images |
| Name strip | name, mark, where, uses, action | nothing new (the item guide already has the text) | nothing |
| Text box (Missions, Chat) | dark box, speaker label, ▼, highlighted words | box colours, highlight colour | nothing |
| Highlighted words | catalogue names found in the text | nothing (items, places from the catalogue) | nothing |
| Lettering | loads a font from local assets | font id, which text uses it | the font, traced from the game's glyphs |
| Quest Status layout | a new generic layout: rows of icon groups and counters | the groups (medallions, stones, songs) | the icons, as now |

Titles: the game's own menu words are its text (`data-licensing.md`: "Game text is the
publisher's"), so committed titles are ours ("Items", "Quest"), and the game's title images come
only from the extractor.

## Decided (the maintainer, 2026-12-09)

- **Panels are a gradient**, light to deep in the theme's colours (chosen over flat, highlights
  and a centre glow). The game's page art is not used, so it isn't extracted.

- **The map only takes the colours.** No skin layout on the Map panel for now (no floor buttons or
  dungeon item row as in the mockup): its panel and frames are recoloured, nothing moves.
- **Order:** 1. dark only, gradient panels, title and side plates; 2. corner cursor, name strip,
  text box; 3. the Quest Status layout and the game's font (needs the PC).
- **Dark only.** The app drops its light mode: dark is the one look, skinned or not.
- **The art frames, it never sits behind text.** Text goes on a solid dark plate (the game's own
  text box and name strip do the same), at 4.5:1 or better. Why: in the mockup, chapter steps
  on the page art read at 2.0:1 for done steps and were called out as unreadable.
- The mockup is `.harness/mockups/game-skin.html` (git-ignored), placeholders for every piece of
  game art.

## Across games

Every plugin that can extract its menu art gets a skin step in the build skill: name the menu's
textures, map its pages to our tabs, check the result against the game's own pause screen
(a screenshot from a shared save's boot recipe, or the maintainer's). A game whose menu art can't
be extracted keeps a colour theme.

## Risks

- Readability: game fonts are made for TV-sized short lines. Long text stays in the app's font.
- I've read the texture names, not the pixels: colours and proportions are checked on a build
  from real files before anything is tuned.
- Effort: about three changes of the size of the theme work (extractor, contract and drawing,
  then the SoH mapping and the check).
