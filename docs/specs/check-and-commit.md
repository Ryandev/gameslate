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
  exits with the status a shell gives for that signal. What is still running a grace period
  after the stop (counted from the stop signal, not from the command's exit) is killed, and a
  second stop signal kills it at once: a command that ignores SIGTERM cannot keep the tool, or a
  second Ctrl-C, hanging.
- **COMMIT-05** A `wait-for-quiet` whose parent has gone (its parent id changed from the one it
  had at its start), whether it is waiting for a quiet machine or its command is running, stops
  by itself, saying so in one line: a waiting one without starting its command, a running one
  stopping the command like COMMIT-04, and gives its marker back.
- **COMMIT-06** `check-and-commit` stopped by SIGTERM, SIGINT or SIGHUP while its check runs
  stops the check and everything the check started, gives the check's marker back and exits with
  the status for that signal; nothing is committed. Not on Windows, which has no groups to stop:
  it runs as it did.
- **COMMIT-07** `check-and-commit --remote` (or `MABEL_CHECK_REMOTE=1`) is run as before: it is
  not put under the stopping of COMMIT-06.
- **COMMIT-08** With a person at a terminal (stdin or stdout a TTY), the command is not given a
  group of its own, which would take away its controlling terminal (a signed commit's passphrase
  prompt, ssh): it runs in the tool's group and a stop is passed to it alone. Agents and
  background runs have no terminal and are grouped as in COMMIT-04.
- **COMMIT-09** The layer outside another (`check-and-commit` above `wait-for-quiet`) waits
  longer before it kills than the one inside it, so what the inner one stopped by escalation is
  gone before the outer one's kill could land on the same moment.
- **COMMIT-10** A `wait-for-quiet` whose parent was already pid 1 at its start is never read as
  orphaned. One started bare from a shell that then exits (`bash -c "node tools/wait-for-quiet.mjs
  -- yarn check &"`) is orphaned like any other and stops: that case can't be told from a stopped
  `check-and-commit`. Agents background `yarn` commands (`yarn check &`), whose yarn stays as the
  parent, never the bare tool.
- **COMMIT-11** A `check-and-commit` whose supervisor is killed with SIGKILL (which no process can
  catch) does not leave its worker, the check or the check's command running: a guard process
  the worker started sees the supervisor gone and stops the worker's group, then kills it after
  the grace period.
