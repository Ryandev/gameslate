# Dreamcast

Read for a Dreamcast game.

   **A HUD's sprites (Sonic Adventure in mabelguide-dreamcast, 2026-12-21).** A Dreamcast game's
   HUD pictures are PVR textures in a PVM (often PRS-packed, `CON_REGULAR_E.PRS`), drawn through
   Ninja sprites: take each picture from the sprite the HUD draws, not by cropping by eye. The
   sprite's `NJS_TEXANIM` (twenty bytes, every field a Sint16: `texid` is one too) gives the texture
   and its cut, u and v with 256 spanning the texture; a smaller sprite that draws part of a
   combined label (SA's `field_label_sprite`, the ring alone under TIME) is the cut to use. The
   boot file's `NJS_TEXNAME` names are zero until the PVM loads them, so a texture id is the PVM
   entry's index: check the sprite's texture list points at the list the PVM fills, and read the
   struct layout from the decomp's header before a probe (the first probe here read `texid` as a
   Uint32). A picture that depends on the character played (the HUD's face beside the lives)
   can't ride one counter, whose icon is fixed: give each character its own counter
   (`lives-<character>`, the same label, each its icon) in a `hideMissing` layout, and the plain
   counter, with no picture, when no character is known.

## Pitfalls seen in real plugins: Dreamcast

- **One placement file per character: one pin a spot, hidden from the others.** Sonic Adventure
  loads an act's set file by the character's letters (`SET0100S.BIN`, Sonic's where a character
  has none; the fields' names, `SETSS00S`, `SETPAST00S`, come from the loader's own calls, not a
  pattern). Read every character's file, merge a spot several place into one pin, and give it
  `hiddenWhen: { not: { any: [{ variant }...] } }` for the characters whose file places it (none
  when all do). An object the game shows to one character only (an upgrade) narrows that list,
  and a pin no character sees is dropped: never write an empty `any` (the schema needs one).
  A mode can pick the file over the character: the last story reads `…L.BIN` whatever the
  character, Sonic's where the act has none. Read it as one more reader of the act, gated on a
  `{ flag }` the decoder sends in `state.flags`, only in acts with a file of their own (elsewhere
  the fallback is the character's file already), its new pins numbered after the characters' so
  their ids stay. Gate on the variable the loader tests, not a save flag of the same name:
  `FLAG_LAST_STORY` stays set after the story (a 100% save's menus hold it set while
  `last_story` reads 0), so a dump where the two disagree tells them apart (2026-12-22). A
  character can also have leftover set files the game never loads (2026-12-23). Know
  each entry's kind by its step function's address in the decomp's symbols, through the act's
  object list, never by its index. A flag array the game tests `!= 0` is pinned
  `{ not: { byte: { set, index, eq: 0 } } }`, not `mask: 1`. A save struct's offsets with no
  SH-4 compiler: `offsetof` over the decomp's headers with `gcc -m32` (no field wider than 4
  bytes lays out alike), then match the bits to a screen that lists them (Emblem Results), in
  that screen's order: it listed Sonic's stages in story order, not by stage number
  (mabelguide-dreamcast, 2026-12-20).
