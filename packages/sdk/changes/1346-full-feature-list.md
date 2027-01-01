- **NEXT** (SUPPORT-44 to SUPPORT-47, #1346): the full list of what a game can have, `FULL_FEATURE_LIST`: 97 features, the 66 of `FEATURE_LIST` and 31 more
  (the game's logo, an overworld map, pictures of the bosses and the characters, and so on), each with a plain sentence, how it is counted and when "not in this game" is fair.
  A `support.json` may answer any of the 31 beside the 66, and nothing asks for them; `"featureList": 2` says it answers all 97, and one left out is then refused.
  The stars still read the 66: `fullListPercent(file)` gives the score on the full list, to compare.
  On those, "not in this game" gives a reason from a fixed list (`NOT_IN_GAME`), word for word, and the check refuses one where the code finds the thing.
  A game whose fights start by chance says so for the Map's enemy features (`fightsByChance`), with a proof.
