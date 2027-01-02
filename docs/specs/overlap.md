# overlap

`mabel-plugin overlap <sourcesDir> <file>...` (`packages/sdk/src/host/overlap.ts`) checks guide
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
- **OVERLAP-12** A file given to `mabel-plugin overlap` that cannot be read is named, one line each (`overlap: no such file: <path>`, or `overlap: not a readable file: <path>` for a directory or a file without permission), before any file is checked: nothing is read or printed, there is no stack trace, and the exit is 2, so a check never passes text it did not read, as `git diff --name-only` handing it a deleted file once made it crash (#633).
- **OVERLAP-13** `overlap --order` lists a passage of ours (a paragraph of a text file, one string of a code file) whose stemmed content words, without stop words, appear in the same order as in a source passage of like length: the longest common subsequence of content words is at least 0.6 of the shorter passage's, and at least 5 words. A retelling with synonyms swapped but the points in the same order is listed (#815). Why: a retelling in the source's order shares few 6-word runs and few words per sentence, so neither other mode sees it.
- **OVERLAP-14** The same points in another order are not listed, and a passage is compared only with a source passage whose content-word count is within half to double its own: a short passage against a long one is never compared.
- **OVERLAP-15** Each listed passage prints its file and line, the share and count, and both passages cut to eight words, with the source's file and line; the list is ranked by share, then by words. `--order` is a list to read, not a gate: it exits 0 whatever it lists. Its last line says what it misses: a retelling in synonyms alone, with no word in common, and that a fight often has one natural order.
- **OVERLAP-16** A source with very few whole sentences (60 or more words per sentence, from 60 words up) is named in a warning on its own line, since a saved scan with its columns mixed together proves nothing in any mode.
- **OVERLAP-17** `mabel-plugin overlap … --order` runs through the CLI and is documented in the sdk README and the usage line.
- **OVERLAP-18** A PDF, given as a file to check or found in the sources folder, is refused before anything is compared: a file whose name ends `.pdf` (any case) or whose text starts `%PDF-` (after a byte-order mark too) is named on one line (`overlap: <path> is a PDF: turn it into text first …`, and for one in the sources folder that it has to be moved out of it), every such file is named, nothing is printed on the output, and the exit is 2, as for OVERLAP-12. Why: read as text, a guide's PDF filled the memory and the run ended out of it (Final Fantasy VII's guide).
- **OVERLAP-19** `overlap --paraphrase` says it is working and that it ended: before each file it writes `overlap: comparing <file> (<n> of <all>)` on the error output, and its last line of results says how many texts were compared, how many sentences are to read and against how many source files, so a run that has finished and one that is stuck no longer look alike. The output stays a list to read that exits 0.
- **OVERLAP-20** The default mode and `--paraphrase` each end by saying what they miss: a retelling that tells a source's points in the source's own order in other words passes both, and `--order` looks for it, and the reader reads for it. _(Ocarina's texts, Final Fantasy VII's guide)_
- **OVERLAP-21** A file to check, or a source, that holds no letter or digit at all (a scanned guide that `pdftotext` turned into page breaks) is refused as a PDF is: named on one line (`overlap: <path> has no words in it …`), every such file named, nothing printed on the output, exit 2. Why: it gave `0 shared run(s)` and exit 0, and counted towards the three sites a guide needs, saying nothing found about a text it never saw.
