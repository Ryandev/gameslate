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
