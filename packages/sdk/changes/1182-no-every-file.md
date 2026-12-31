- **NEXT** (FILES-45, FILES-46, FILES-47, #1182): a manifest with `minSdk` 0.62.0 or later may not ask for every file of a folder: a `files` pattern whose whole
  file name is `*` (`*`, `Bin64/*`, and the any-folder form) is refused naming the pattern, and so is a location with neither `files` nor `extensions`. Patterns that
  name a start or an end (`level*`, `*.pak`) are allowed. A plugin made for an older sdk keeps loading, and its page still puts "every file" first.
