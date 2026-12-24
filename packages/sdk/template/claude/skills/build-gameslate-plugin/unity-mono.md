# Unity and Mono

Read for a Unity or Mono game.

**A Mono game (Unity):** Mono lists a class before its fields are laid out, so check a class is
laid out before caching an offset from it. Pin the runtime library by hash. Never log text read from
memory without checking its shape first. Walking a chain, count steps, not names
(gameslate-blasphemous, 2026-12-23).

## Pitfalls seen in real plugins: Unity and Mono

- **A Unity game's files:** read offsets unsigned; a script index of -1 is a deleted script; a
  GameObject's first component is its Transform; climbable platforms can sit in the logic scene, not
  only the room's. Check whether rooms' coordinates overlap before choosing one seamless map, and
  list every room scene and account for everything in it (gameslate-blasphemous, 2026-12-23).
- **Spread a long look over polls.** Reading a map's thousand cells and the save's flags in one
  poll took 273 ms on a busy laptop, and the sandbox switches a plugin off over its time. Read about
  a hundred objects a poll, start again when the list changes part of the way through, and hold it
  with a test that counts the reads of each poll.
- **Read each part apart:** the place, the map, the finds. One that can't be read keeps its last for
  about two seconds, then shows nothing and says why in the plugin's log; the others go on.
- **A made-up memory needs bytes after each object, and gaps where there is nothing.** With neither,
  a text read too long, or one at the end of the heap, passes every test
  (all gameslate-blasphemous, 2026-12-23, not yet checked in play).
- **When work is spread over polls, only a finished look may reset the failure count,** and the biggest
  query is tried on a slow clock too.
