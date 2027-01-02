- **NEXT** (ACHIEVE-01 to ACHIEVE-07, #1172): a catalogue may hold `achievements`: a list of
  titles and descriptions with the pack's own links to the save (`follow`: `things`, `once` or
  `number`), a `place`, an `enemy`, a `closesAfter` or `closes`, a `group`, and a `credit`; the
  schema is strict, so no trigger, badge or address fits beside the words. The pack check reports a
  link to something the pack lacks, an enemy that is no Ref entry, a `closesAfter` that is no
  walkthrough step and a repeated id; `achievementPlaceProblems` checks places against a pack's
  own maps; `compareAchievementLists` names the ids, titles, descriptions and credit date a release
  changed. Nothing draws the list yet.
