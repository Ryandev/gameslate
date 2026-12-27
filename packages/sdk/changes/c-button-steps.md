- **NEXT** (PADREF-97): a `sequence` step may be `c-up`, `c-down`, `c-left` or `c-right`: the N64's
  C buttons, drawn as the arrow of that way and named "C-Up", "C-Down", "C-Left", "C-Right" (a
  screen reader, the hover title). A pad row's `sequence` accepts them (`SEQUENCE_WORDS`); a
  Reference entry's `sequence` already took any word. `up`, `down`, `left` and `right` stay the
  D-pad's. They are no `withDirection`. An older core prints `c-up` as words, so a plugin using
  them requires the sdk that holds them.
