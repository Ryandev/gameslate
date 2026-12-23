# overlap

`gameslate-plugin overlap <sourcesDir> <file>...` (`packages/sdk/src/host/overlap.ts`) checks guide
text against the sources it was written from. The default mode lists runs of 6 or more shared
words; `--paraphrase` lists sentences that follow a source sentence (#209).

- **OVERLAP-01** `overlap --paraphrase` lists a sentence in which at least 0.6 of its stemmed
  content words, and at least 4, are also in one sentence of a source, with that source sentence
  and the shared words. A sentence that keeps a source sentence's words with synonyms or word
  order swapped is listed even though it shares no 6-word run. Why: on 2026-12-22 a re-review
  found close paraphrase in all 12 Ref manuals that the 6-word check passed with 0 runs.
- **OVERLAP-02** A sentence on the same topic as a source, in its own words, is not listed: it
  shares fewer than 4 content words or under 0.6 of its own.
- **OVERLAP-03** Each listed sentence prints with its file and line, the source sentence it follows,
  and the shared words with their share. `--paraphrase` is a list to read, not a gate: it exits 0
  whatever it lists.
- **OVERLAP-04** `overlap`, with or without `--paraphrase`, rejoins a word that a source (or the
  checked text) splits across a line end with `¬`, a soft hyphen or a hyphen, before comparing, so
  a run copied from OCR'd text is still found. A plain hyphen may be a compound's own, so `overlap`
  reads it both ways and keeps the longer run (`well-` / `known`); `¬` and a soft hyphen only join. Why: on 2026-12-22 a run copied from a guide's
  archive.org text (`con¬` / `trols`) was reported as 0 shared runs (#240).
