- **NEXT** (FILES-27 to FILES-29, #551): a `files` pattern with `*` as its folder part
  (`*/*.gdi`) now reaches folders named for a release, with spaces, brackets, apostrophes,
  commas, `&`, `!` and `+` ("Sonic Adventure (USA)"), as well as plain ones. `.`-hidden folders,
  links, control, bidi and zero-width characters and Windows device names stay out, and the
  names a manifest may write are as strict as before. A player who accepted such a pattern
  earlier is asked again, since it reaches more. A plugin needs nothing changed, but one that relies on
  the wider reach (a disc folder with a space in its name) sets `minSdk` to this release: an older
  core reaches only plain names and would leave that folder out. A plugin that
  worked round it by listing the folder's own name can drop that.
