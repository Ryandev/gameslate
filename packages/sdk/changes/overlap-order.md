- **NEXT** (OVERLAP-13 to 17, #815): `gameslate-plugin overlap <sourcesDir> <file>... --order` lists each
  passage of ours (a paragraph, or a string of a code file) that tells a source passage's points in
  the source's order: the longest common subsequence of stemmed content words is 0.6 or more of the
  shorter passage's (5+ words), against a source passage of like length. Each line gives file:line,
  the share, and both passages cut to eight words, ranked; it is a list to read and exits 0 (a fight
  often has one natural order). It says it misses a retelling in synonyms alone, and warns on a
  source with very few whole sentences (`findOrderRetellings`, `formatOrderRetelling`,
  `sourcesWithFewSentences`).
