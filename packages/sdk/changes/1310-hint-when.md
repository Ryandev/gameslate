- **NEXT** (CHAT-32, CHAT-33, CHAT-34, CHAT-35, CHAT-36, CHAT-37, #1310): a written hint may carry `requires.when`, a condition
  (the same the rest of a pack uses) that only `met` shows, and an empty `locationIds` then means anywhere. An empty `locationIds`
  with no `when` is refused when `hints.json` is read, saying it would never show (it used to show nothing without a word).
  `mabel-plugin validate` names a `when` that reads an item, counter, mission, flag set or variant the pack lacks.
  **A plugin whose hints use `when` sets `minSdk` to NEXT** (`HINT_WHEN_SDK`): an older core drops the field, and a hint with places listed
  would show at the wrong moment; validate says so. New exports: `HINT_WHEN_SDK`, `conditionReferenceProblems`.
