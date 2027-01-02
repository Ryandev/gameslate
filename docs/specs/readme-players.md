# The README, for players

#313, part of the first-ten-minutes epic (#308). **Decided (the maintainer, 2026-12-31):** "minimize
duplication with the gh-pages, sell it but keep it brief & direct to gh-pages for details". So the
README opens with the site's own line, links the site, and holds only what a visitor to the code needs.
What it held until then is in `docs/`, word for word.

## Criteria

- **README-01** Its sections come in order: what it is, the links, a picture, Install, Security, Help or
  join in, How it's made, Licence; and it stays under 550 words.
- **README-02** The README lists no games and no plugin version: the site has the games, the organisation's
  page the plugin repositories, and it links both. Why: a table named each pinned version, so every pin
  rewrote the README (16 commits in a day, and conflicts). A pin touches no `README.md`:
  `tools/pin-plugin.mjs` writes only the lock, the manifest copies and the index, and
  `yarn release-plugins` neither checks nor commits the README.
- **README-03** Its one picture is `docs/pictures/devices.png`: the site's own three screens, of Freedoom,
  never a commercial game's, and it says so.
- **README-04** Install names both Windows and Linux, the Windows installer by the name the release
  carries, and gives the one-line Linux install (`docs/specs/linux-install.md`) beside the manual
  steps, with no word that it is unfinished. It says that a Linux game is started through
  `~/.local/bin/mabel run`, and that the phone is on the same network. Security names both things that can leave the PC, Chat
  and a problem report.
- **README-05** Every project `docs/credits.md` links is one a pinned plugin's manifest credits,
  by URL; nothing is credited that no plugin uses.
- **README-06** The README says that most of Mabel is written with AI and who directs it, and links the whole
  statement (`docs/how-ai-is-used.md`: how AI is used, who is responsible, how it is checked) and the
  disclaimer's words from #306 (`docs/credits.md`), whose way to reach the maintainer about rights is a
  link to this repository's issues, not an address.
- **README-07** The bug report form exists at `.github/ISSUE_TEMPLATE/bug_report.yml`, asks for what
  happened, the game and version, the operating system and the Mabel version, and the README
  links it.
- **README-08** What the README's rewrites moved is where it was sent: `docs/development.md`,
  `docs/install-linux-manual.md`, `docs/install-windows.md`, `docs/safety.md`, `docs/how-ai-is-used.md` and
  `docs/credits.md` exist, the README links each, and every relative link on them names a file.
