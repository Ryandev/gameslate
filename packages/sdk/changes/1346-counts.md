- **NEXT** (SUPPORT-49 to SUPPORT-52, #1346): an entry of `support.json` can carry its `count`: `have`, `of`, `from` (where the game's own total comes from) and `missing` (by name).
  A `yes` or `partial` on a share needs its count on the full list and for the 31 new ids; with no known total it is `partial` at most. Older records read as before.
  `mabel-plugin open-list plugin --built dist/<id> --maps <built maps>` prints what each game doesn't have yet, counted and by name: start there to flesh out a game.
  `countFullList`, `findPinPicture` and `bossNotesKeys` are the count and the app's own picture matching.
  `mabel-plugin support plugin --built dist/<id> --maps <built maps>` refuses a mark higher than the maps show; without `--maps` it names the marks it didn't check.
  `open-list` exits 1 when a mark is higher than the code finds.
  Both refuse a `--maps` folder that isn't there. With `"featureList": 2`, `support` refuses a mark the pack alone shows is too high, where an older record gets a note.
