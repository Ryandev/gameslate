- **NEXT** (QUEST-103 to 106, #1487): an entry of the actor notes may carry `namedWhen`, beside or in place of `seenWhen`: while it holds, the
  enemy's name, picture, places and drops may show, with no tick, no ring and no part in the "met/listed" count. Use it where the story opens an
  entry and the game keeps no record of a meeting; `seenWhen` keeps meaning met. `actorNamed(facts, state, ctx?)` says whether either opens it, and
  `liveLabelsHeld` asks it. The notes' schema is strict, so a plugin using the field requires the sdk version that has it: an older core refuses the file.
