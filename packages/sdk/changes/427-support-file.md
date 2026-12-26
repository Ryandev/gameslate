- **NEXT** (SUPPORT-01 to SUPPORT-16, #427): a game's support record can be a file,
  `plugin/<game>/support.json`, in place of the YAML at the top of its README. Each feature is
  `yes`, `partial`, `not_yet` or `not_in_this_game` (a score leaves the last out, and the record's
  `notInGameReasons` says why, by feature path: a missing reason is refused). The stars are worked
  out from the features, never typed in: `supportStars(file)` returns the stars, the percent, the
  features not yet `yes` by name and what is not in the game with its reason, and
  `supportStarsText` is the popup's words (Map 50, Items 15, Missions 15, Ref 15, Chat 5; 5 stars
  only with a `playthrough: { date }` on record, else 4.5; the weights and cut-offs are constants
  in `support-stars.ts`). The README's generated block carries the stars line. It adds the map's type,
  fog of war, what was tested (version, system, what it runs in, how, by `human` or `AI`), the name
  to show, official links (https only, never a game or archive file) and an empty `pictures` field.
  `gameslate-plugin support` reads the file when there is one, else the README's YAML, says which
  it read, and keeps the README's generated block in step. `gameslate-plugin move-support
  <gamesDir>` moves a plugin's READMEs over, and a new plugin starts with the file. Exports
  `SupportFileSchema`, `parseSupportFile`, `supportScore`, `moveSupportToFiles` and the block
  helpers; a plugin using the file requires this version, since an older `support` command would
  find no YAML.
