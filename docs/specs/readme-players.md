# The README, for players

#313, part of the first-ten-minutes epic (#308). The README is for someone deciding whether to
install GameSlate and then installing it; developer detail is in `docs/development.md`. The
maintainer, 2026-12-23: write the wording, including the AI statement, and he reviews it.

## Criteria

- **README-01** The README's sections come in the ticket's order: what it does, a picture, supported
  games and systems (a paragraph, no table), install, safety, how to report a problem; the AI statement, credits and
  disclaimer follow.
- **README-02** The README lists no games and no plugin version: it has no games table and no
  `gameslate-<system> <x.y.z>` pair, and says in one paragraph where the games are listed instead,
  linking every pinned plugin's repository (from `plugins.lock.json`) by name. Why: the table named
  each pinned version, so every pin rewrote the README (16 commits in a day, and conflicts). A pin
  touches no `README.md`: `tools/pin-plugin.mjs` writes only the lock, the manifest copies and the
  index, and `yarn release-plugins` neither checks nor commits the README.
- **README-03** The picture is a file in the repo that shows Freedoom or GameSlate's own screen,
  never a commercial game's: it is one of the approved Freedoom screens in `tests/ui-baselines/`.
- **README-04** Install names both Windows and Linux, the Windows installer by the name the release
  carries, and gives the one-line Linux install (`docs/specs/linux-install.md`) beside the manual
  steps, with no word that it is unfinished.
- **README-05** Every project the Credits section links is one a pinned plugin's manifest credits,
  by URL; the README says nothing is credited that no plugin uses.
- **README-06** The README holds the AI statement (how AI is used, who is responsible, how it is
  checked), the disclaimer's words from #306 and a way to reach the maintainer about rights that
  is a link to this repository's issues, not an address.
- **README-07** The bug report form exists at `.github/ISSUE_TEMPLATE/bug_report.yml`, asks for what
  happened, the game and version, the operating system and the GameSlate version, and the README
  links it.
- **README-08** What the README's rewrite moved is where it was sent: `docs/development.md`,
  `docs/install-linux-manual.md` and `docs/safety.md` exist, and the README links each.
