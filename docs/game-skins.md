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
| Tab names | the page shown names its tab | a name per tab, in our words | or: the game's title images, extracted |
| Cursor | four corner brackets round the picked slot | colour, or four corner image ids | the corner images |
| Name strip | name, mark, where, uses, action | nothing new (the item guide already has the text) | nothing |
| Text box (Missions, Chat) | dark box, speaker label, ▼, highlighted words | box colours, highlight colour | nothing |
| Highlighted words | catalogue names found in the text | nothing (items, places from the catalogue) | nothing |
| Lettering | loads a font from local assets | font id, which text uses it | the font, traced from the game's glyphs |
| Quest Status layout | a Ref section with `slots: { columns }` draws its entries as icon slots, a tap opening the entry below; an entry not revealed yet keeps its place, blank | the sections (medallions, stones, songs, quest items), with where and uses | the icons, as now |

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
- **Dark only.** The app drops its light mode: dark is the one look, skinned or not. One exception
  (the maintainer, 2026-12-25, "i like the pale, leave as is"): the pages of Ref's game manual
  (`ref-manual.md`, #540) are pale paper, like a printed manual. The bars around them and every
  other tab stay dark, and text on the paper still meets 4.5:1.
- **The art frames, it never sits behind text.** Text goes on a solid dark plate (the game's own
  text box and name strip do the same), at 4.5:1 or better. Why: in the mockup, chapter steps
  on the page art read at 2.0:1 for done steps and were called out as unreadable.
- The mockup is `.harness/mockups/game-skin.html` (git-ignored), placeholders for every piece of
  game art.

## Decided: Settings and the page rules (the maintainer, 2026-12-09)

- **Settings is a page, not a pop-up,** opened by the bar's cog, which every screen has.
- **Every screen shows every page the game offers (decided, the maintainer, 2026-12-09).** No
  switches to hide pages, no one-page mode with its own header and cog, and the share link and
  its QR code open the whole app (an older `#panels=…` link is only stripped from the address).
  Why: the switches made the cog, the bar and each page's header depend on how many pages were
  on, and a screen could look different from every other.
- **One bar (decided, the maintainer, 2026-12-09, replacing the plates):** the game's logo on the
  left, the panels' tabs centred, the cog on the right. A tab is its icon, the game's where the
  theme names one, else the app's; the page shown adds its name, and a wide bar names every tab.
  The narrowest phones drop the logo first. Options sit in each page; the place name on the map,
  under its floor buttons; health and magic with the items. Why: plates, arrows and dots were
  three ways of saying where you are, and reaching a page took several taps.
- **One look for every game.** A game without a theme gets the default one (gold pages, the same
  bar), so there is one Settings page and one navigation to build and learn.
- **No swipe between pages.** It can't work on the Map page, where a drag pans the map.
- **Replaced (the maintainer, 2026-12-25, #546): "Two levels, no sub-pages", and Settings taking
  the game's colours.** Settings is now a list of pages, each with breadcrumbs and its own `#`
  address, and always wears GameSlate's own look (below). It was a gold card per section, items
  on dark cards opening in place; a plugin page with its own back button was the only sub-page.
- **Pop-ups only for a long list** (a checklist) **or a short task** (a QR code to scan, confirming a removal).
  In Settings a popup is for one short question or answer, by the rules below.

## Decided: Settings' shell (the maintainer approved the mock-up on 2026-12-25, #546)

Covers Settings only; the Map's icon-and-word buttons (MAP-10) stay as they are. Criteria:
`docs/specs/settings.md`, SETTINGS-155 to 166.

**Look**
- Settings always wears GameSlate's own look, whatever game is playing: charcoal, white, and the
  icon's red (`--brand-red`, the icon's, named once). Never the game's colours or heading font.
- One column on every screen, the phone's layout. The cog stays on the right, apart from the
  centred tabs (SHELL-01 to 06).

**Pages and popups**
- A page is for something to read or change. A popup is for one short question or answer.
- Every page has breadcrumbs, not a back button, and its own `#` address (`#settings/<page>`,
  read against a closed list). Tapping a step returns to the same place in that list.
- Never a popup on a popup. Tapping outside or pressing Escape cancels, Cancel has the focus
  first, and the page behind doesn't scroll.
- A popup says what goes and what stays before it asks. It is the only confirmation.

**Buttons**
- Words only, no icons. The exceptions: "Add a phone or tablet", the page's one lead action, and
  × for close or dismiss.
- Solid red: the next step, such as Update or Install. Outlined: everything else.
- Red outline and red word: Delete or Remove, always and only.
- Buttons that belong together are the same width, stacked on the right.

**Words**
- No tooltips: a phone or tablet can't hover. The explanation is on the page.
- A state is a mark and a word, never a colour alone.
- Amber (`--waiting`) means only "waiting on you".
- "No switches to hide pages" (SHELL-01) stands until #316.
- Walkthrough: the open chapter is the current one, first, so it carries no "you are here"; the
  next-step box is headed "Next", as its chapter is just below.
- Mockups: `.harness/mockups/settings.html` and `fixes.html` (current against proposed).

## The game's lettering: findings and the proposal (2026-12-09, needs a decision)

A preview from the player's own `oot.o2r` (scratch code, on the PC) drew all 140 characters of
`nes_font_static`. They are 16×16 I4 with the ink in the colour channels (alpha is opaque), and
each character's advance is measured from its own pixels (rightmost inked column + 2; a space
6). That means the game's width table (`sFontWidths`) is never copied into a repo.

Proposal, for the maintainer to agree:

- **sdk:** a new asset output kind, `font`: `{ id, glyphs: [{ char, width, height, ink, advance }] }`,
  the bitmaps as bytes. The plugin's asset code fills it from the archive, as it does icons. That
  needs sdk 0.4.2 and a core built on it: an older core refuses the kind.
- **Core (daemon, generic):** it turns the glyphs into a TrueType file (one square contour per
  inked pixel, so the font is the game's pixels at any size), writes `fonts/<id>.ttf`, and
  serves it with local assets.
- **Theme:** `gameFont: <id>` with where it's used (headings, plates, the text box's line). The
  web loads it with `@font-face` once the file exists, and keeps the bundled heading font until
  then. Long text stays in the body font.
- **Not committed:** the font file, the bitmaps, the preview. Only the code and the ids.

## UI checklist

A mockup or UI change passes these before it is shown (the `review-ui` lens runs them):

0. **Settings follows its own shell rules** (above), not items 1 and 2 (#546): pages with
   breadcrumbs in GameSlate's own look. Items 3 and 4 hold there too.
1. **Two levels at most.** Section, then item. No accordion in an item, no sub-pages. One scoped
   exception: a plugin card's Credits dropdown (SETTINGS-53, the maintainer, 2026-12-14, #32).
2. **A level looks like itself.** Section titles sit on the gold; items are dark cards. Nothing at
   one level is drawn like another. One scoped exception: slots under a game's dark pictures
   (THEME-08) take a light `slotBg`, with dark lettering on them (Doom 64, 2026-12-12).
3. **Text on solid plates, 4.5:1 or better**, including struck-through and muted text.
4. **Touch areas at least 44 px**, a dot or chevron included. What takes a tap is asked of the
   browser (`document.elementFromPoint`), not worked out from boxes, and a control that is moved is
   checked against everything it can land on: pins, counts, the player, not only its own kind
   (the floor marks covered pins, 2026-12-27).
5. **One meaning per colour.** Green: on, done. Red: missing health, destructive, a warning
   (no connection, the AI's quota reached). Gold: the theme, and what's selected. A status
   (Playing) takes the theme's trim, not green. The health and magic meters keep their own red
   and green whatever the theme, as the games draw them.
6. **Type:** the heading font for titles, the body font for text and counts; mono only for
   versions and paths.
7. **Say a thing once.** No label repeating what sits right below it; no badge for what position
   already shows.
8. **The quietest thing is the least important.** Not tracked is shown quietly, by the unknown
   mark (design rule 4).
9. **Same tone everywhere:** a card's gradient doesn't stretch with its height.
10. **Show only what helps:** a folder path only when there is more than one to tell apart.
11. **What opens comes into view** (a tapped item's details, an opened card), and is still open
    after the list around it is drawn again (tap A, B, then A).
12. **Nothing pinned under the bar.** Everything a page shows, its options and status included,
    renders in its scrolling column; only a warning for every page may sit under the bar
    (SHELL-14). The one-time `.local` offer is made on the unpaired page, which has no bar (SHELL-21).
13. **One choice out of a short, fixed list shows every choice at once** (SETTINGS-354): a row per
    choice, one marked, each with its line of explanation where it has one; a tap on a row picks
    it. No dropdown (the maintainer, 2026-12-27, #833). The Map's floors and places stay tabs, a
    dropdown only where they don't fit (2026-12-25).
14. **A notice goes in one of five places** (the maintainer, 2026-12-27, #818; `docs/specs/notices.md`):
    GameSlate is busy: the bar in the cog's button and the row at the top of Settings, no box, no
    other bar. Something waits on you and the game goes on: the number on the cog and Needs you,
    never a line on a page. The page can't show your game: one line under the tabs, the most
    serious only, with its way out. You just did something: one short message at the bottom. Something
    is missing from a page: the page says why in that spot, once; a pop-up only for a question the
    game can't start without, or one the player opened.

## Design rules (every game)

**Decided (the maintainer, 2026-12-15):** "this speaks to needing a design rulebook or guidelines
that carries over to any UI". These hold for every game, skinned or not, beside the checklist
above; the `review-ui` lens checks both. Specs: ITEMS-29, ITEMS-30, ITEMS-31, MISSIONS-05,
SETTINGS-63.

1. **Graphics over text.** Where the game has a picture for a thing (an item, a collectible, a
   set), show the picture, not a word or a symbol for it. Why: "I want to use graphics instead of
   icons where possible"; a list of dotted circles told the player nothing a heart would.
2. **State is the thing's own picture, coloured or greyed.** Collected or held: in colour.
   Missing: dimmed. Not tracked: grey in a dashed frame, as a slot grid draws it. No separate
   status dot beside a picture. Why: "use the heart graphic but grey/colour it based on state …
   drop the dotted circle if you have a graphic to show".
3. **Done is the green tick on the right**, the one Missions gives a done step, wherever a row
   is done or collected. Why: "use the green tick (like missions) on the right when done".
4. **Unknown is the one unknown mark, never words.** Anything the game isn't reporting shows the
   generic question mark in a dashed ring (`UnknownMark`), named "Not tracked" for screen readers
   and a long press; a count's unread part is "10/19 · 2" and the mark. It is the same for every
   game. Why: "can we use an icon instead of 'Not tracked' everywhere (a generic icon, not zelda
   specific…)".
5. **No abbreviation where a picture exists.** A slot or row whose item has a picture built shows
   it in every state; its short label ("Btl") is only for an item with no picture yet. Why: "the
   bottle graphic icons under inventory just show 'Btl' again use an icon when you have one".
6. **Not tracked never looks like missing.** Missing is dimmed or an empty ring; not tracked is
   the unknown mark in the quiet ink, or a picture greyed in a dashed frame. Why: unknown is not
   false (`fail-loud.md`): a player told an item is missing goes looking for one they may hold.
7. **Consistency where possible.** One thing is drawn one way everywhere, and the items in one
   list share one shape, so a row's look differs only by its state. A checklist row with no
   picture, beside rows that have one, keeps the same square frame with a "?" in it, never a
   round dot. Why (the maintainer, 2026-12-15): "under figurines an uncollected item has the
   square dotted outline with the model inside, an unknown is a circle dotted line, instead I
   want the same consistent outline the square one, but for the model, just put a question mark.
   A design rule should be consistency where possible".
8. **Dashed means not tracked, and nothing else.** A step or row still to do is a solid ring; a
   dashed outline (a ring, a frame) only ever says the game isn't reporting it. An empty place (a
   slot not found yet, a song not learned) is a well sunk in the page with a solid edge, and a
   plain checklist's row not tracked has the unknown mark, not a dashed dot (`ui-check-marks`
   fails on any other dashed border). Why: the
   maintainer approved solid to-do rings on 2026-12-15, so the dashed unknown mark and the to-do
   ring stop looking alike.
9. **The marks are explained in one place**: Settings → "How to read GameSlate", drawn with the
   app's own marks, never a tappable "?" beside them. Why (the maintainer, 2026-12-15): "I'd drop
   that (?) tappable & instead we should put something under settings describing how to read the
   UI"; "we just need to express them in a single place". A new mark is added to that card in
   the same change.
10. **An entry's facts are labelled and apart: Where, Needs, Reward, in that order; never one
    sentence holding all three.** Wherever an entry opens (a checklist row, an item's details, a
    Ref entry, a timeline entry such as the Bombers' Notebook's, a mission) it gives where the thing is, what
    it takes and what it gives each on its own line under a small label in the quiet ink, drawn
    by the one component in every place, and
    leaves out a line it has nothing for, never a placeholder. What else it says (an item's uses
    as bullets, a Ref entry's other notes) comes after the lines. A reward given in tiers is one
    line a tier under the Reward label, the count first, with the middle dot the app uses
    between a count and what it counts: "10 · A bigger wallet". A pack fills `where`, its needs
    and `reward` separately rather than writing the reward into the where sentence.
    Why (the maintainer, 2026-12-16): "I think the great fairies text needs a split between
    Where: & Reward: & I think this split applies to alot, like tingle statues, treasure charts.
    I'm sure theres others, perhaps we need a design rule here." Then, on the same lines for item
    details and Ref: "Looks better, but I'd split per reward line and lead with count under gold
    skulltulas '20 - stone of agony\n30 - bigger wallet' or something like that otherwise sounds
    good go for it". Specs: ITEMS-32, ITEMS-34, ITEMS-35, QUEST-07, MISSIONS-22 (a timeline entry, asked
    for everywhere that fits on the same call: design rule 7), MISSIONS-23 (a mission).
11. **The app shows only what the player has seen.** Anything ahead is a count, a "?" or a tap to
    reveal, never a name, picture or place, unless the game's spoiler level allows it. One
    setting per game decides it for every page, the map and the chat: three rows in Settings →
    Spoilers (not a dropdown, 2026-12-27), "Only what I've found", "Where to go next" (the default)
    and "Everything", asked once the first time a game is opened. "Where to go next" shows the next
    step's title, place and what it needs; how to do it is one tap away, on **Show how**
    (SPOILERS-77, #840: the first version gave the directions at once, and the maintainer
    asked "is that not a spoiler"). Every "?" has a Reveal under
    it, which shows that one thing, accepting the spoiler, remembered per game and thing, undone
    by "Hide revealed again" in Settings; the chat may then name it. A pack says when a thing is
    safe to show with `revealWhen`, and its always-shown text names places, not bosses or
    twists. **Decided (the maintainer, 2026-12-16):** "perhaps we need a dropdown option here
    between all the options & then we use that from settings to decide what is drawn"; "Id add
    one caveat and thats a button under each question mark/item to reveal, accepting any spoilers
    (per item)". It replaced three switches that each did part of the job (Items' "Hide items not
    found yet", Missions' "Hide quests not reached yet", Ref's "Unlocked" / "All"). The default
    level was the lead's choice, not the maintainer's: one constant, `DEFAULT_SPOILER_LEVEL`.
    Specs: `docs/specs/spoilers.md` (SPOILERS-01 to SPOILERS-20).
12. **Every progress count opens what's left.** A count or percentage a completionist chases
    (rooms, relics, items, enemies, bosses, spells) is tappable, and lists what's still missing,
    in the pack's own names, under the spoiler level's rules (rule 11: at levels 1 and 2, what's
    missing is a count, an area or a "?", never a name the player hasn't seen). A pack says which
    checklist a counter opens (`opens`, or a set's `counter`); a quantity held (hearts, ammo,
    money, a level) is an `amount` and opens nothing. `progressCountProblems` lists a count
    toward a whole that opens nothing: a warning in `gameslate-plugin validate`, and a new
    plugin's pack test asserts none. Why (the maintainer, 2026-12-17, in a live review of
    Symphony of the Night): "The 'Rooms Explored' would be handy if you could tap this & it tell
    you what rooms have not been explored? (Last one, goes toward that 100% completionist gamer,
    you could have caught that, maybe an audit?)". Specs: ITEMS-41 to ITEMS-44.

A pack's part: every slot item and every checklist set (and entry, where the game draws one) names
a picture its asset code builds (the plugin build skill's "Pictures" line), so the core has a
graphic to show.

## Across games

Every plugin that can extract its menu art gets a skin step in the build skill: name the menu's
textures, map its pages to our tabs, check the result against the game's own pause screen
(a screenshot from a shared save's boot recipe, or the maintainer's). A game whose menu art can't
be extracted keeps a colour theme.

### N64 icons from the ROM (2026-12-10)

Every N64 game has a theme (gameslate-n64 0.136.0). Icons come from the game's own HUD or menu
pictures, decoded on the player's PC from their ROM, where a decomp says where each sits:

| Game | Icons (release) | Not drawn, and why |
|---|---|---|
| Super Mario 64 | Power Star, coin, Mario's head (0.137.0) | caps, keys and the logo are 3D models |
| Paper Mario | heart, flower, coin, Star Point, Star Piece, boots, hammer (0.138.0) | partners are sprites, not icons |
| Banjo-Kazooie | honeycombs, egg, feathers, Mumbo token, Jinjo, head (0.139.0); note, tinted as the HUD's code draws it (0.142.0) | the jiggy is a model |
| Mario Kart 64 | 15 items, 8 drivers (0.140.0) | |
| Diddy Kong Racing | balloons, banana, trophy, key, amulets (0.141.0) | |
| Star Fox 64 | Arwing, bomb, gold ring, team portraits (0.143.0) | |
| F-Zero X | 30 pilot portraits, the race's "1st" marker (0.144.0) | the machines are 3D models |
| Donkey Kong 64 | melon, banana coin, orange, crystal coconut, film, golden banana (0.145.0) | ammo's picture follows the kong; the kong heads didn't assemble into a face from their cells |
| Harvest Moon 64 | all 28 tools and 21 key items, as the pause screen draws them (0.147.0) | the rucksack's goods have no grid to show them |
| Mario Golf 64 | all 18 golfers' faces, as the round's HUD shows them (0.150.0) | |
| Dr. Mario 64 | none yet | the art is compressed, with relocated pointers in its animation data: more than an icon pass |
| GoldenEye 007 | none | the HUD's ammo icons sit in the game's compressed texture bank; its decoder would have to be ported from `n64decomp/007`, which carries no licence |
| Kirby 64 | none | the HUD art is greyscale (I4/IA4), tinted by the drawing code, among 1,000+ unnamed pictures; the one colour logo is painted into the title screen's checkered background |
| Smash Bros. 64 | none | its pack shows per-player counters, with no slots: a stock icon can't follow the fighter a counter holds, and the art needs a VPK0 decoder |
| Wave Race 64, Yoshi's Story, Pokémon Stadium, Mario Party, Quest 64 | none | their decomps carry no licence (checked upstream, 2026-12-10), so no art positions are taken from them |
| Body Harvest, Bomberman Hero, Mario Party 3 | none | the same: their decomps carry no licence, and each plugin takes facts only (its README's Licence line) |
| Castlevania: Legacy of Darkness, Mario Tennis | none | no decomp maps their art: Legacy of Darkness has none (its addresses come from Castlevania 64's), and Mario Tennis's only covers the boot chain |
| Space Station Silicon Valley | none yet | its decomp (mkst/sssv) is CC0 but names no HUD picture: the art sits unnamed in its overlays, so a power cell's picture would need a search like Kirby 64's (2026-12-11) |
| Doom 64 | the eight weapon pickups and six keys, from the ROM's WAD (gameslate-n64 e4a9f92, next release) | the fist and pistol have no pickup; the sprites' packing and layout are known only from the GPL DOOM64-RE, so the reader was built in a clean room, as the map decompressor was |
| Pokémon Puzzle League | none | no counter or slot the game draws a picture for |
| Conker's Bad Fur Day | none | its counters are drawn as 3D models: the chocolate (`hud_drawBlocks`, one block a point of energy) and the cash (`hud_drawModel`) |
| Perfect Dark (gameslate-perfectdark) | none; its theme is its blue menu palette, `g_MenuColours[1]` (0.4.0) | its weapons and gadgets are 3D models; the menus' only pictures are the mission-select thumbnail of each stage and the completion stars (`g_TexGeneralConfigs` 13–36, `mainmenu.c`), and a stage picture would need a new place in the app |

The others keep the app's icons with their theme until someone maps their art. A tint is applied
only where the game's drawing code sets it; never guessed.

## Risks

- Readability: game fonts are made for TV-sized short lines. Long text stays in the app's font.
- I've read the texture names, not the pixels: colours and proportions are checked on a build
  from real files before anything is tuned.
- Effort: about three changes of the size of the theme work (extractor, contract and drawing,
  then the SoH mapping and the check).
