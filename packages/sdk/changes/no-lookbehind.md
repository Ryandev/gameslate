- **NEXT** (BROWSER-10, #1091): `namesMatcher` no longer builds a regular expression with a
  lookbehind, which Safari reads only from 16.4. It matches the same texts. A plugin changes nothing.
