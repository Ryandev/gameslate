- **NEXT** (PADREF-97, #819): a `sequence` step may be `c-up`, `c-down`, `c-left` or `c-right`: the N64's
  C buttons, drawn as the arrow of that way and named "C-Up", "C-Down", "C-Left", "C-Right" (a
  screen reader, the hover title). A pad row's `sequence` accepts them (`SEQUENCE_WORDS`); a
  Reference entry's `sequence` already took any word. `up`, `down`, `left` and `right` stay the
  D-pad's. They are no `withDirection`. In a Reference entry's or a moves
  page's `sequence` an older core prints the words as text; in a pad row's `sequence` it refuses the
  pack (the schemas are strict). Either way a plugin using them sets `minSdk` to the version that
  holds them.
