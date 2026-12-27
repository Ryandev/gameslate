# Drawn maps

Read before you paint a map's picture from the game's own tiles, textures or models.

What Legend of Mana's, Chrono Trigger's and other games' painted maps taught by 2026-12-25. The
picture's frame, cells and ids are in `maps.md`; the 256 MB an asset may write is in `assets.md`.

## Before painting

- **Settle texture formats from a snapshot's video memory or draw list,** at once, not by trying
  formats until one looks right.
- **Copy the file that identifies the game along with its map files,** and run the real build on the copy the
  same day: without that file the build doesn't know the game (Sonic Unleashed, 2026-12-27).
- **Ask which ground the recorded players stand on before drawing all of it:** the rest may be scenery.
- **Pick a map's files by the state they are for** (the story, the time of day), never the first
  listed: that one can be another visit's.

- **A whole room in pure green, yellow or blue is stand-in shapes:** the game shows a painted picture
  there. Lay that picture over the room through the camera it was painted from (Ocarina of Time's
  Link's House, `room-paint.ts` in gameslate-shipofharkinian).
- **Before leaving out a floor, look for it in the boss's and other objects' files,** not only the room's.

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

- **Measure every room before you fix one:** the share of its walkable ground whose top surface is
  missing, untextured, black or plain grey. A contact sheet hides a room that is half missing. Write
  the test with the game's first drawn map, gated on the player's files, and have it list the rooms
  over the limit (`plugin/zelda/tools/scenery-archive.test.ts`, gameslate-shipofharkinian).
