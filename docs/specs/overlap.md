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
- **OVERLAP-04** Before comparing, a word an OCR source splits at a line end is rejoined: a letter,
  then a not-sign (¬), a soft hyphen or a hyphen, then the newline, then a lowercase letter ("con¬\ntrols",
  "con-\ntrols" read as "controls"), in a source and in the checked text, for both the run check
  and `--paraphrase`. A run shared through such a split is reported. Why: on 2026-12-22 the
  Xenogears manual copied "at the controls of …" from a guide whose text split "controls" over
  two lines, and `overlap` reported 0 runs (#240).
- **OVERLAP-05** A hyphen in the middle of a line is left alone, and so is one at a line end
  when the next line starts with a capital or a digit (a list dash stays a dash). A hyphen at a
  line end before a lowercase letter could be an OCR split ("con-\ntrols") or a compound that
  wraps ("well-\nknown"), so it is read both ways, joined and kept, in a source and in the
  checked text, and a run that either reading finds is reported. Each hyphen is read on its own,
  so a run through both kinds of split ("the con-\ntrols of a well-\nknown ship") matches "the
  controls of a well-known ship" (#305). A word with more than 6 such hyphens reads all joined or
  all kept, not each its own. A not-sign (¬) and a soft hyphen always join. A run that a longer
  reported run already holds is not listed again.
  A word split over three or more lines rejoins whole. The text's line numbers don't move.
- **OVERLAP-08** U+2010 (hyphen) and U+2011 (non-breaking hyphen) at a line end count as a
  hyphen: read joined and kept, as an ASCII `-` is (#378).
- **OVERLAP-09** The run search takes a bounded number of steps for the text it reads and throws
  past it, so a search that stops being linear fails a test and doesn't hang (#378).
- **OVERLAP-10** A run through very many split words is found in time linear in its length: the
  search shares the words it has taken and copies none of them per step (#378).
- **OVERLAP-11** A shared run of any length is found: the search holds no more than a fixed
  stack depth for the text's length, whether the run is plain words or words split at line
  ends (#423).
- **OVERLAP-06** `--paraphrase` rejoins a split word without cutting the sentence it is in: a tail
  alone on its line, or a word split over three lines, leaves no blank line, so the sentence stays
  one sentence, and its line number is where it starts (#305).
- **OVERLAP-07** `--paraphrase` reads a line-end hyphen both ways too, so a wrapped "well-\nknown"
  counts as the shared word "well-known" and not as one word no source has (#305).
- **OVERLAP-12** A file given to `gameslate-plugin overlap` that cannot be read is named, one line each (`overlap: no such file: <path>`, or `overlap: not a readable file: <path>` for a directory or a file without permission), before any file is checked: nothing is read or printed, there is no stack trace, and the exit is 2, so a check never passes text it did not read, as `git diff --name-only` handing it a deleted file once made it crash (#633).
