# stray-merge

`node tools/stray-merge-check.mjs <main> <head>` (#321) fails a pull request whose merge of `main`
changed a file by hand that git did not leave in conflict. Why: on 2026-12-23 two pull requests'
merges of `main` (#269 at `5945b062`, #296 at `1a27a4a7`) held 31 and 32 files they had never
touched at an older state; merging either would have removed #283, #289, #292, three plugin pins
and several tools from `main`, with no conflict, and their checks were green or still running (the
tests that would have failed went with the code). A third, #281's `4ac361bf`, deleted two files.

It reads each merge commit on the branch since it left `main` (`main..head`) with
`git show --remerge-diff`, which lists what a merge holds beyond the merge git would make itself,
and takes out the files `git merge-tree` reports in conflict: those are ordinary settling. What
remains is the fault. It needs the whole history: CI runs it with `fetch-depth: 0`. Making the
check required is a repository setting, not part of this change.

- **STRAY-01** A branch whose merges of `main` are clean, such as the merge `gh pr update-branch`
  makes, passes.
- **STRAY-02** A merge that settled a conflict passes, in a file the pull request also changes; the
  conflicted file is the only one the merge changed by hand.
- **STRAY-03** A merge that put back a file `main` changed, and the pull request never touched,
  fails; the refusal names the merge and the file, and every such file, not the first.
- **STRAY-04** A branch with no merge commit passes. With two merges, only the one that holds a
  file by hand is named, and a merge that is on `main` already (not in `main..head`) is not read.
- **STRAY-05** A hand change in a file that was not in conflict fails even when the pull request
  also changes that file: there is no exception. The change goes in its own commit after the merge.
- **STRAY-06** The refusal says the fix: go back to the merge's first parent and merge `main`
  again. A merge of more than two parents, and a shallow history, are refused, never passed.
- **STRAY-07** The command exits 1 listing them, 0 when there are none, and 2 without its
  arguments.
- **STRAY-08** A workflow runs it on every pull request only, with the pull request's own head
  (not GitHub's merge of it) checked out with the whole history, and no write permission. It runs
  `main`'s copy of the command, so a branch from before the command, or with a changed copy, gets
  the same answer.
