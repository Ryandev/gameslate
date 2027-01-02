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

`node tools/criterion-ids.mjs` reads the same ids and adds the open pull requests by number
(#1610). It reuses `spec-next-id.mjs`'s readers (`gather`, `nextIds`, `collisions`) and does not
replace it: `spec:next-id` still covers every `origin` branch, pull request or not. It asks
`gh pr list` for the open pull requests and reads each one's head branch as `origin/<branch>`.

- **SPECID-06** `criterion-ids free ITEMS [count]` prints the next free ids for the area: above
  every number used on `origin/main`, in the working tree, or in any open pull request's specs.
- **SPECID-07** `criterion-ids check` fails when an id this branch adds (from the commit it forked
  from `origin/main`) is defined on `origin/main` or in another open pull request, and names that
  pull request by number and branch. The branch's own pull request, given by `--own` or the
  current branch, doesn't count against it. CI runs it on a pull request.
- **SPECID-08** When GitHub doesn't answer (the fetcher fails, or gives something that isn't a list
  of pull requests), both commands say so and exit 1: no id is printed and none is cleared. An
  empty list that GitHub did give is an answer.
- **SPECID-09** An open pull request that can't be read here (from a fork, or its branch isn't
  fetched) is named and fails both commands, never counted as adding nothing.
