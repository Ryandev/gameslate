- **NEXT** (SUPPORT-55, #1435): `mabel-plugin open-list` also shows what a `yes` still lacks: a `yes` starts at 80%, and the rest was never
  shown. After the open features come "Yes, with something missing", each with its count and the missing ones by name, and "Yes, with
  no count or no total", a line for each that nobody knows all of, with what would settle it. The first line counts all three. Run it again on a game you thought finished, with
  `--maps`: pictures are counted only from built maps. No mark, star or exit code changes, and `support.json` needs nothing new.
  For code that calls the sdk: `openListLines` takes `openList(record, found, { hasMaps })` in place of `openFeatures(record, found)`.
