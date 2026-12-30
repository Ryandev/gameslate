# Unity and Mono

Read for a Unity or Mono game.

**A Mono game (Unity):** Mono lists a class before its fields are laid out, so check a class is
laid out before caching an offset from it. Pin the runtime library by hash. Never log text read from
memory without checking its shape first. Walking a chain, count steps, not names
(mabelguide-blasphemous, 2026-12-23).

## Pitfalls seen in real plugins: Unity and Mono

- **A Unity game's files:** read offsets unsigned; a script index of -1 is a deleted script; a
  GameObject's first component is its Transform; climbable platforms can sit in the logic scene, not
  only the room's. Check whether rooms' coordinates overlap before choosing one seamless map, and
  list every room scene and account for everything in it (mabelguide-blasphemous, 2026-12-23).
- **Spread a long look over polls.** Reading a map's thousand cells and the save's flags in one
  poll took 273 ms on a busy laptop, and the sandbox switches a plugin off over its time. Read about
  a hundred objects a poll, start again when the list changes part of the way through, and hold it
  with a test that counts the reads of each poll.
- **A list that grows with the save is read some at a time, round and round, the last answer kept between.**
  Count a settled poll's reads at the size a finished save has: the game's scene files give it when no such
  save is at hand. Hollow Knight's walls took about as many reads as the save had records, 2,500 by the end.
- **Never keep a thing by its address alone.** The game puts a new record in an old one's place, so a broken wall
  was missed. Test it by rewriting one record where it stands.
- **What is kept over a failed read belongs to one save.** Test with two saves that share nothing, and fail each
  read of the second's first poll: the last save's rooms and ticks showed for a moment (all 2026-12-29).
- **Read each part apart:** the place, the map, the finds. One that can't be read keeps its last for
  about two seconds, then shows nothing and says why in the plugin's log; the others go on.
- **A made-up memory needs bytes after each object, and gaps where there is nothing.** With neither,
  a text read too long, or one at the end of the heap, passes every test
  (all mabelguide-blasphemous, 2026-12-23, not yet checked in play).
- **When work is spread over polls, only a finished look may reset the failure count,** and the biggest
  query is tried on a slow clock too.
- **For the enemies, look for a static list of living things** (Blasphemous's `Entity.livingEntities`:
  the player, people and shots too), and for where one stands, the movement controller that keeps its
  last position; one without it needs `readUnityPlaces` (`memory-offsets.md`).
- **Such a list holds enemies the player can't see yet:** buried, faded out, in a hidden corner. Each
  kind needs a sign that it's in sight (`seen`, sdk 0.34.0, or the game's own state), or it isn't sent.
- **Send nothing new while a room loads.** The game makes a fresh player and gives back what they had
  last, so full health and no money showed for a moment: wait for its own "changing level" to end
  (all mabelguide-blasphemous, 2026-12-24 and 25).
- **Ask first whether the build is Windows or Linux:** the same Unity version lays its Mono structures out
  differently on each (most class fields sat 8 bytes further on in Hollow Knight's Windows build). The
  library's own small accessor functions, read with `objdump`, give most offsets, and the number of classes
  in the game's own code file checks the walk.
- **Look early for the game's own map object:** Hollow Knight's says where each of its rooms goes. And for a
  position the game keeps in a field of its own, before measuring Unity's memory.
- **Read an "explored" list on a new save before trusting it.** Hollow Knight's holds about 80 rooms at the
  start of a game, the endings among them.
- **Refresh the mappings before following pointers.** The game's memory grows after a save loads: the
  room's name read as nothing until `refreshMappings` was called, while older objects read fine.
- **The title screen isn't a save.** Hollow Knight's masks already read full there: look at the room first.
- **A long live test prints each change as it happens.** One that spoke only at its end was silent for
  three minutes, and its failure told nothing.
- **The game's own map says what to pin; the room's file says where.** The game hangs its marks beside or
  above the thing. How far real benches sit from their marks also proves the rooms are placed right.
- **Rooms that share an area's name share its `reachedWhen`,** or one unvisited room hides the name
  everywhere. A place behind a breakable wall waits for that wall, and so do its pins.
- **Check the drawing against every room's own file, not pictures of a few:** no floor, door or thing cut, every
  pin on the paper. It found a door the cropping had cut. A way out can stand far outside its room, so clamp
  it to the room before measuring from it.
- **On the Whole map, say where the player is.** One shared by all rooms can't draw the arrow (core #1006):
  put the area's name on the player's own room, which the Map then rings.
- **Round a live position.** A player standing still trembles in the sixth decimal, so every poll looked
  like a change.
- **Check a field's name against what the game prints.** Hollow Knight's `hasDashSlash` is the Great Slash and
  its `hasUpwardSlash` the Dash Slash.
- **One Mono query takes 64 fields of a class.** Ask for a bigger class under several keys; a test's made-up
  memory must give those keys one shared layout (both Hollow Knight, 2026-12-29).
- **Cut a picture by the sprite's own shape.** An atlas packs sprites tightly and may turn them, so the box
  around one holds bits of its neighbours. Trim empty margins, or a thing is drawn tiny.
- **Where two guides differ on what a place needs, look in the scenes for the flag that opens it.** Hollow Knight's
  Isma's Grove needs a crank turned first, which only the scene settled.
- **Check every named mark against the real files as soon as marks are named:** two rooms that overlap gave a
  station to the wrong one, which no made-up world showed.
- **Send a story's flags all together or not at all:** half of them give a wrong Next (all 2026-12-29).
- **Open the app early.** 440 passing tests missed the absent `registry/games/<id>/manifest.json` (no map at
  all), lines too thick for a phone, and pins that gave hidden places away
  (all from Hollow Knight, 2026-12-28 and 29; not released, and only its first room read in the game).
- **Object names aren't unique.** Hollow Knight calls a hundred pickups "Shiny Item": key each by its room, its parent and
  its name, and test the whole table against the files.
- **A thing's record is made when its room is first left,** so no record means unknown in a room been in, and
  still there in one never entered. Only things the game brings later need a record to be drawn.
- **Find how the game itself hides a nook.** Hollow Knight saves the cover it lifts: a pin under a cover waits for that
  record, and needs no list of secrets.
- **Prove pickups against the save's own counts, over every shared save,** and explain each shortfall by a named shop or
  person. Then list what no save has taken: that part isn't proved.
- **A copied save puts the player beside almost anything:** Hollow Knight's dream gate, written into the copy, set
  them down in the room to test. On a bench the first key only stands them up. Never the owner's save (2026-12-29).
- **A second system's version of a game you already read:** first compare the two, before any run. Disassemble both
  `Assembly-CSharp.dll`s (Mono.Cecil prints every type, field and instruction) and build everything from both sets of
  files, hashing each output. Blasphemous's Windows and Linux code differed by one line of text and all 384 outputs were
  the same, so only the core's two layouts were new: Mono's, and the engine's when the plugin uses `readUnityPlaces`.
- **Both versions' programs go in `executableHints`,** and each build gives its `gameCodeSha1`: a Windows Unity program is
  the stock player, the same file in many games.
- **A test copy that starts but breaks may be your sandbox:** Blasphemous makes an empty `DLC` folder in its own data
  folder as it starts, and in a read-only one the new game was a black screen. Read the game's own log
  (`output_log.txt`) for the first exception, not the last (all mabelguide-blasphemous, 2026-12-29).
- **Read a count from the field the game counts in, never a list's length.** Three grubs freed in one room are one
  entry on Hollow Knight's list, so "Free the grubs" could never end. A fixture keeps its lists as the game does.
- **The game's own map says which save field reveals each mark.** A name learned on meeting is two pins with
  opposite `hiddenWhen`, over a "known" flag that is always sent; check every person has exactly one pin at every
  save point (2026-12-29).
- **Before drawing a state from a save, check the save has the case.** All the freed grubs in the shared saves were
  in one room the game's map leaves out.
