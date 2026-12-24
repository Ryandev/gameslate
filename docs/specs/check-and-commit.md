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
