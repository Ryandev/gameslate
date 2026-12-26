- **NEXT** (SUPPORT-01 to SUPPORT-10, #427): a game's support record can be a file,
  `plugin/<game>/support.json`, in place of the YAML at the top of its README. Each feature is
  `yes`, `not_yet` or `not_in_this_game` (a score leaves the last out); it adds the map's type,
  fog of war, what was tested (version, system, what it runs in, how, by `human` or `AI`), the name
  to show, official links (https only, never a game or archive file) and an empty `pictures` field.
  `gameslate-plugin support` reads the file when there is one, else the README's YAML, says which
  it read, and keeps the README's generated block in step. `gameslate-plugin move-support
  <gamesDir>` moves a plugin's READMEs over, and a new plugin starts with the file. Exports
  `SupportFileSchema`, `parseSupportFile`, `supportScore`, `moveSupportToFiles` and the block
  helpers; a plugin using the file requires this version, since an older `support` command would
  find no YAML.
