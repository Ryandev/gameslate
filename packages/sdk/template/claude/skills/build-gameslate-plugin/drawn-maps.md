# Drawn maps

Read before you paint a map's picture from the game's own tiles, textures or models.

What Legend of Mana's, Chrono Trigger's and other games' painted maps taught by 2026-12-25. The
picture's frame, cells and ids are in `maps.md`; the 256 MB an asset may write is in `assets.md`.

## Before painting

- **Settle texture formats from a snapshot's video memory or draw list,** at once, not by trying
  formats until one looks right.
- **Ask which ground the recorded players stand on before drawing all of it:** the rest may be scenery.
- **Pick a map's files by the state they are for** (the story, the time of day), never the first
  listed: that one can be another visit's.

## Painting

- **Choose what to cut away by the heights a player can stand at,** so a roof goes and a bridge stays.
- **Mask ground per pixel,** not per tile or triangle: a tile is often half ground, half drop.
- **Apply a piece's bones before you place it,** or its parts land around the wrong origin.
- **Paint no lines into the picture:** the app draws them. Keep a full tile grid out of an outline's
  strokes too, and take shadows and drop lines from the side two tiles share.
- **Brighten with one curve for the whole map, near-black left alone:** a curve a room shows at the
  joins, and lifted black turns empty space into ground.
- **Size pictures for an iPad,** zoomed in, not for a phone or a contact sheet.

## Proof

- **Measure the share of walkable ground painted in every room** and list the low ones. A contact sheet
  hides a room that is half missing.
