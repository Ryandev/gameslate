# The README, for players

#313, part of the first-ten-minutes epic (#308). The README is for someone deciding whether to
install GameSlate and then installing it; developer detail is in `docs/development.md`. The
maintainer, 2026-12-23: write the wording, including the AI statement, and he reviews it.

## Criteria

- **README-01** The README's sections come in the ticket's order: what it does, a picture, supported
  games and systems, install, safety, how to report a problem; the AI statement, credits and
  disclaimer follow.
- **README-02** The games table is the one `tools/readme-games.mjs` renders from the pinned
  plugins' manifests, between its markers, and has a row for every game of every plugin in
  `plugins.lock.json`, the PlayStation and GameCube plugins included. A README whose table differs
  from the tool's fails (a stale generated file); every pinned plugin has a "Read in" entry.
- **README-03** The picture is a file in the repo that shows Freedoom or GameSlate's own screen,
  never a commercial game's: it is one of the approved Freedoom screens in `tests/ui-baselines/`.
- **README-04** Install names both Windows and Linux, the Windows installer by the name the release
  carries, and does not claim a one-step Linux install while #23 is open.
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
