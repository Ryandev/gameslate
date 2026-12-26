- **NEXT** (SUPPORT-26, #729): `gameslate-plugin move-support` no longer refuses a game whose README
  says `items: partial`: it writes the partial with an empty note and lists it as to be filled in
  (`MoveSupportResult.toFill`); the `support` check still refuses the record until the note is written.
