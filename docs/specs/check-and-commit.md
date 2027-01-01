# check-and-commit

`yarn check-and-commit -m "<message>" <path>...` (`tools/check-and-commit.mjs`, and the plugin
template's copy) runs the whole check, then commits only the named paths.

- **COMMIT-01** A path argument holding a newline is refused before the check starts, with a
  message that says to pass the paths through `xargs -a <file>`, and nothing is committed. Why:
  on 2026-12-22 zsh passed two paths on two lines as one word, six plugin repos each ran a full
  check, and each then failed at `git commit` with "pathspec did not match" (#207).
- **COMMIT-02** A path argument that names no file in the working tree, the index or HEAD is
  refused before the check starts, with a message naming the path, and nothing is committed. A
  file deleted and staged, or deleted on disk but still in the index, is not refused: committing
  a removal is legitimate. A file on disk that git ignores and that is in neither the index nor
  HEAD is refused the same way, naming it as ignored, since `git add` would refuse it; an
  ignored file already in the index is not refused. Why: the same #207 failure, from a mistyped
  path.
- **COMMIT-03** Arguments the tool doesn't know (`-F <file>`, for `-m`) are refused at once, with
  no wait for a quiet machine, while another check holds the machine. Why: on 2026-12-22 a
  `check-and-commit -F <file>` sat in the queue before it could fail (#241).
- **COMMIT-04** A `wait-for-quiet` that is waiting for a quiet machine looks at its parent on
  every poll and once more right before it starts its command: when the parent has gone (its
  parent id changed, or that process no longer exists) it starts nothing, gives its marker back,
  says in one line that the process that started it has gone, and exits 1. Why: on 2026-12-30 a
  check whose parent was stopped waited on, then ran a whole check nobody read and held the
  laptop's slot for 29 minutes (#1207). The command stays in its caller's group: the gaming PC's
  runner pauses a check by that group. A leftover is still possible when the parent dies while the
  command already runs: the waiter passes SIGTERM and SIGHUP on to it, but a parent stopped with
  SIGKILL sends nothing, so that command runs on to its end, holding the marker until then. A check started in the background by a shell that then ends (`sh -c "yarn check &"`) has a parent that goes at once, so it stops: start it from a parent that lives until it ends. The second test of a parent that has gone matters on Windows, where the parent id never changes.
- **COMMIT-05** `--on <sha>` (7 characters of it or more) refuses at once, before the check, unless HEAD is
  that commit, naming both; a branch's name isn't taken, since it may be what moved. Why: on 2027-01-01 a
  commit meant for the tip of a stack went on the commit before it. Its check passed, since a check reads only the
  tree, and it was handed on with the wrong parent.
