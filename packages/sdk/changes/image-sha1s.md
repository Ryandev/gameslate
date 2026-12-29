- **NEXT** (SETTINGS-827 to SETTINGS-831, #1059): an image build may list several sha1s, `sha1s` (1 to
  20, no repeats, 40 lower-case hex each) in place of `sha1` and never beside it, for two dumps of
  one disc that differ in bytes the game never reads; any one of them is the image, and a dump not
  listed is refused as before. A manifest using it needs `minSdk` 0.54.0 (`SHA1S_SDK`): an older core's
  strict schema refuses the key. `BuildPin`'s image form is now `{ kind: 'image', sha1s }` (a build
  with `sha1` gives a list of one). The permission reads "sha1 1a2b3c4d… or 2 others", its key lists
  the sha1s sorted, so an update that adds or drops one asks the player again and a one-sha1 build's
  key is as it was. The template's `pin-provenance.test.ts` traces every sha1 of a `sha1s` build.
