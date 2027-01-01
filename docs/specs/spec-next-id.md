# spec-next-id

`node tools/spec-next-id.mjs` (`yarn spec:next-id`) gives the next free criterion id and finds ids
two branches both took. Asked by the maintainer, 2026-12-25: "turn recurring failures into checks".
Why: twice in two days two open branches took the same id (`ITEMS-75`; `SPOILERS-46`, `-47`).
`tests/spec-trace.test.ts` reads only the tree it runs on, so each PR passed CI and the second
merge broke main, or the author renumbered after the fact.

When to run it: `git fetch origin`, then `yarn spec:next-id ITEMS` before writing a criterion, and
`yarn spec:next-id --check` before pushing. It reads `docs/specs/*.md` on the working tree and on
every `origin` ref without checking anything out, and prints when it last fetched.

- **SPECID-01** `spec-next-id <prefix> [count]` prints the next free ids for the prefix (any the trace reads, TRACE-01): above
  every number the working tree and any `origin` branch uses, so an id another open branch took is
  skipped, and so is one only promised (italic, not built), of any number of digits.
- **SPECID-02** `spec-next-id --check` fails, naming the id and the refs, when a criterion this
  branch adds (relative to the commit it forked from `origin/main`, so an id main took since still
  counts) is defined on another `origin` ref, main's tip included, whether with the same text or not.
- **SPECID-03** `--check` passes when no added id is defined elsewhere, and this branch's own
  remote ref doesn't count against it.
- **SPECID-04** Every run says how many remote refs it read and when `git fetch` last ran, so
  stale refs show.
- **SPECID-05** The tool reads hundreds of `origin` refs without overflowing a buffer: refs whose
  `docs/specs` is the same tree are read once and share the result (each still counts as a ref and
  is named in a clash), and the rest are read in small batches, so a clone with 400 refs
  gives the same answer as one with 3.
