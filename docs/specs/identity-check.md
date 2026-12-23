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
  Claude's address (the model's name is a pattern, not a list). The pattern is narrow on purpose: a
  new model family, or a name with a suffix such as `Claude Opus 5.6 (1M context)`, is refused
  until `CLAUDE_NAME_PATTERN` is widened.
- **IDENT-04** `GitHub <noreply@github.com>` is accepted as a committer, and only as one, and only
  on a commit whose author is declared. GitHub as an author, or a GitHub-made commit carrying an
  undeclared author address (the account's primary email), is refused.
- **IDENT-05** A `Co-Authored-By` trailer is checked like an author: an undeclared one, or one that
  isn't `Name <email>`, is refused. A space before the colon (`Co-Authored-By : …`) is still a
  trailer to git, so it is read as one.
- **IDENT-06** The identity about to commit (`git var GIT_AUTHOR_IDENT` and `GIT_COMMITTER_IDENT`)
  is refused when undeclared, before the commit exists: by the pre-commit hook and by
  `check-and-commit` (which also reads its message's trailers), before it starts the check.
- **IDENT-07** In `range` mode (CI's log is public) a refusal names the commit and which part
  (name or email) is undeclared, never its value.
- **IDENT-08** A range is cut at the commit that added the tool: a commit that is an ancestor of
  that commit is not checked, however the range reaches back to it (a new branch, a force-push). The
  cutoff is by ancestry, not by date: a commit on a branch cut before the tool's commit is not an
  ancestor of it, so it is checked in full, and fails if it carries an undeclared identity. Such a
  branch is re-authored (author only, the same tree) before it merges.
- **IDENT-09** A missing or malformed `.mailmap` fails the check (exit 2): with nothing declared,
  nothing could be checked, and that is not a pass. A line must parse whole (`Name <email>`, then
  at most the address it maps from), so `Ann Dev <ann@x.test> <broken` is malformed, and a file
  that declares no one (empty, or only comments) is refused, whatever the range.
- **IDENT-10** CI runs the check over the range the token check uses, the pre-commit hook runs it
  on the pending identity, and `check-and-commit` runs it before the check.
- **IDENT-11** A merge commit GitHub makes passes: its author is the declared noreply address
  (the maintainer's "Keep my email addresses private" setting is on in GitHub's Settings → Emails;
  the latest merges on `main`, checked 2026-12-23, carry it) and its committer is GitHub (IDENT-04). Were the setting
  turned off, GitHub would stamp the account's primary email as author, and IDENT-04's author rule
  refuses it: the setting is what keeps merges passing, and nothing here switches it on.
- **IDENT-12** `dependabot[bot]` at `49699333+dependabot[bot]@users.noreply.github.com` (its public
  address) is accepted as an author, and only with GitHub as committer, the shape of Dependabot's
  pull requests (`.github/dependabot.yml`). As a committer, beside another committer, or with
  either part changed, it is refused like any undeclared identity.
- **IDENT-13** A plugin made by `gameslate-plugin init` declares in its `.mailmap` the git config
  identity (`user.name <user.email>`) of the person who ran it, plus Claude, never this project's
  maintainer, and `init` prints that it did, since the address is published with the repository. That
  person's commits pass its hook. Chosen over shipping the check switched off: an off check protects
  no one until someone remembers to turn it on, and the address is one the person's commits carry
  anyway. When git has no identity, the `.mailmap` declares only Claude and says to add the person;
  commits are refused until then, as git would refuse them for having no identity.
