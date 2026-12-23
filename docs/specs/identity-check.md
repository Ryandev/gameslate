# identity-check

`node tools/identity-check.mjs` (#224) refuses a commit made under an identity `.mailmap` doesn't
declare. Asked by the maintainer, 2026-12-22: "raise a ticket to block email addresses not declared
in .mailmap". Why: main's history holds the maintainer's personal address on 71 merge commits
GitHub made, and a machine name (`Claude (thinkpad)`) on three commits; no check looked at
identities. It never rewrites history: commits already on main stay as they are.

What `.mailmap` declares is the name and address at the head of each line; an address a line maps
from is not declared. Claude's co-author line carries the model's name, so any `Claude <model>`
at the declared Claude address is accepted (`Claude (thinkpad)` is not).

- **IDENT-01** A commit in the checked range whose author or committer email isn't declared is
  refused.
- **IDENT-02** A commit whose author or committer name isn't declared is refused, even at a
  declared email (`Claude (thinkpad)` at Claude's address), and so is a declared name at another
  declared identity's email.
- **IDENT-03** A commit by a declared identity passes, and so does one by `Claude <model>` at
  Claude's address (the model's name is a pattern, not a list).
- **IDENT-04** `GitHub <noreply@github.com>` is accepted as a committer, and only as one, and only
  on a commit whose author is declared. GitHub as an author, or a GitHub-made commit carrying an
  undeclared author address (the account's primary email), is refused.
- **IDENT-05** A `Co-Authored-By` trailer is checked like an author: an undeclared one, or one that
  isn't `Name <email>`, is refused.
- **IDENT-06** The identity about to commit (`git var GIT_AUTHOR_IDENT` and `GIT_COMMITTER_IDENT`)
  is refused when undeclared, before the commit exists: by the pre-commit hook and by
  `check-and-commit` (which also reads its message's trailers), before it starts the check.
- **IDENT-07** In `range` mode (CI's log is public) a refusal names the commit and which part
  (name or email) is undeclared, never its value.
- **IDENT-08** Commits before the commit that added the tool are not checked, however a range
  reaches back to them (a new branch, a force-push): history made before the rule is never failed
  by it. A commit after it is.
- **IDENT-09** A missing or malformed `.mailmap` fails the check (exit 2): with nothing declared,
  nothing could be checked, and that is not a pass.
- **IDENT-10** CI runs the check over the range the token check uses, the pre-commit hook runs it
  on the pending identity, and `check-and-commit` runs it before the check.
- _IDENT-11 (not built: the maintainer's call, #224 item 3) A merge commit GitHub makes passes the
  check. GitHub stamps the account's primary email as its author, so either the maintainer turns on
  "Keep my email addresses private" in GitHub's Settings → Emails, or `.mailmap` declares that
  address on purpose. Until then every such merge fails IDENT-04's author rule._
