- **NEXT** (GAMECODE-01, GAMECODE-03, GAMECODE-04, GAMECODE-10, GAMECODE-11, #1249): a plugin may give each game a file of its own: the manifest has no `code`,
  and every game has a `live` (`file`, `sha256`, the facts of its sources and the pin categories of its pack), which `mabel-plugin build` writes. **A plugin that
  uses it sets `minSdk` to NEXT**: an older Mabel says "needs a newer Mabel" and keeps the version it has. `openGame` reads a game's file once, runs the bytes it
  hashed, and refuses a file that describes another plugin, another game, or other facts than its manifest holds.
