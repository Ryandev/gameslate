- **NEXT** (QUEST-108, #1499): an entry of the actor notes may carry `absentUntilNamed: true`: until `seenWhen` or `namedWhen` lets it be named, Ref's
  list has no "?" tile for it and counts it nowhere, and a chip only such entries have is not offered; at the Everything level it shows. Use it where the "?" itself tells too much, as for a boss.
  The notes' schema is strict, so a plugin using the field sets its `minSdk` to the version that has it: an older core refuses the whole file.
  An entry with neither condition is refused, as nothing would ever name it. In a list with `namesSafe` the field does nothing.
