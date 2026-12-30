# Xbox 360

Read for an Xbox 360 game.

## Pitfalls seen in real plugins: Xbox 360

- **A Hedgehog-engine town's map is its navigation mesh, and its archives are LZX.** Sonic
  Unleashed (mabelguide-xbox360, 2026-12-20) keeps each town's floor as plain XML (`<mesh>.NAVI.XML`:
  vertices and triangles) in its `CmnTown_<town>.ar`, named by the town stage's `Stage.stg.xml`,
  and its medals in the stage's `*OBJ.set.xml` files (type, index, position). The archives are
  XMemCompress LZX (magic 0x0FF512EE, each block a fresh LZX stream): decode Huffman codes through
  one lookup table, not a bit-by-bit search, or QuickJS crawls; and test the decoder with
  hand-encoded streams that reach every path (explicit offsets, repeat swaps, the length tree,
  aligned blocks, run codes, a block across frames), since flat trees leave most of it untested.
  Draw the border as the edges only one triangle has, wind every triangle one way (a walkway over
  a street otherwise cancels into a hole under the nonzero fill), frame the pins too (medals sit on
  roofs, off the floor), and read only the set files the stage lists that exist: a stage lists
  files its disc doesn't have. An Xbox 360 disc's build is its `default.xex`'s execution info (key
  0x40006, media id at +0, title id at +0xC), past 4 KiB: read the header's own size (u32 at 0x08)
  first. A fake XDVDFS in tests lays directories out as trees (left pointers, folders, an empty
  one), or a reader that only follows right pointers passes.
- **A chain to the player checked in one place loses only the position when it reads wrong.**
  The Sonic Unleashed chain is checked in one town, so a wrong vtable, an off-heap pointer or a
  NaN in another drops the position, keeps the place and counters, and goes to `memory.log`
  (`fail-loud.md`'s one-field rule); throwing lost the whole sample until the review caught it.
- **A game's flags looked up by name are read by position, and only the positions commit.**
  Sonic Unleashed (mabelguide-xbox360, 2026-12-21) names its save flags in a FlagList.xml on the
  disc and its code looks each one up by name, then reads it by its place among the list's flags
  of its type. A plugin's live code gets only game memory and a catalogue's conditions are fixed,
  so a table built from the disc can't feed them: commit the positions of the flags the pack reads
  (an id, data-licensing's "ids commit"), never the list or its names, and check them against the
  player's own file in a gated test that compares a digest of the "position=name" lines, so the
  names stay out of the repo too. Read the records the game allocates one by one in a few reads
  of neighbours (never across a wide gap the game may not have mapped), check the vector's length
  against the list's count and each value against 0/1 (a wrong read drops the flags alone), and
  show nothing until a flag every played save has (the World Map visited) is set, so a blank save
  never reads as nothing cleared.
- **Strip XML comments before reading a game's XML with patterns.** Games keep old values
  inside comments: Sonic Unleashed's Dragon Road keeps a mission's old start commented out
  inside `<Position>`, and a regex read it as the start (mabelguide-xbox360 `2ea54c0`,
  2026-12-22).
- **Each playable form can have its own start tag: read the stage file before calling a start
  absent.** Sonic Unleashed's night acts have no `<Sonic>` start, so a survey reading that tag
  reported "no start" and a brief relayed it; each night stage file starts the Werehog under
  `<Evil>`. Open one file of each kind of stage and list its top-level tags before writing a
  reader for it (mabelguide-xbox360 0.2.19, 2026-12-22).
- **A game's own number may not be a plain number: never parse it loosely, and never quote it.**
  Two of Sonic Unleashed's night stage files write a start coordinate with an `f` after it, or
  with two points, which the game reads its own way. `parseFloat` would guess; the reader reports
  the start unreadable and the map pins the route's own first point (the guide path, which begins
  by the start in every act whose start reads), saying so in the README. Describe such a value's
  shape in a comment, never the value: a review caught a disc's coordinate quoted in a doc
  comment as the example (mabelguide-xbox360 0.2.19, 2026-12-22).
- **Read a list of objects by type pattern one element at a time.** Matching `<(\w+)>…</\1>`
  over the list's body takes each object whole, so a field inside an object that shares a type's
  name (`<Ring>0</Ring>` in a spawner) is never read as a second object; a test holds that case
  (mabelguide-xbox360 0.2.19, `readSetObjectsMatching`).
