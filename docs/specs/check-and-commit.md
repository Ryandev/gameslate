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

Stopping a check (`tools/wait-for-quiet.mjs`, which `yarn check` and `yarn verify` run under, and
`check-and-commit`; the plugin template carries the same files). On macOS and Linux; Windows
keeps what these tools already did there. Why: on 2026-12-30 a stopped `yarn check-and-commit`
left its `wait-for-quiet -- yarn check:run` running with no parent, and one of them ran a whole
check nobody read from 21:41 to 22:10, holding the laptop's slot for 32 minutes (#1207).

- **COMMIT-04** `wait-for-quiet` stopped by SIGTERM, SIGINT or SIGHUP, while its command runs or
  while it waits, stops the command and everything the command started, gives its marker back and
  exits with the status a shell gives for that signal.
- **COMMIT-05** A `wait-for-quiet` that is waiting for a quiet machine and whose parent has gone
  (its parent id changed) stops by itself, saying so in one line, without starting its command,
  and gives its marker back.
- **COMMIT-06** `check-and-commit` stopped by SIGTERM, SIGINT or SIGHUP while its check runs
  stops the check and everything the check started, gives the check's marker back and exits with
  the status for that signal; nothing is committed.
- **COMMIT-07** `check-and-commit --remote` (or `MABEL_CHECK_REMOTE=1`) is run as before: it is
  not put under the stopping of COMMIT-06.
