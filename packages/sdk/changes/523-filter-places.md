- **NEXT** (QUEST-98, QUEST-99, #523): a catalogue actor-filter choice may carry `locationIds`, a list
  of several of the state's `locationId`s, in place of the one `locationId` (a boss room and the
  floors around it). A choice that names both, or an empty list, is refused. A filter that
  `startsOnHere` is valid when any choice names either, and its list opens on the choice that holds
  the player's place.
