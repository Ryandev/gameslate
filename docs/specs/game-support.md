# Game support record

A game's support record: what a player gets, kept as one file in its plugin repo and checked
against the built code (#427, part A). The maintainer decided on 2026-12-26 "go with the data half
as proposed, pictures field empty". Part B (what the website and the app draw from it) is not here.

- **SUPPORT-01** A game's support record is one file, `plugin/<game>/support.json`, read by
  `gameslate-plugin support` in place of the YAML at the top of the game's README. A feature it
  marks `yes` that the built code doesn't have fails the check, as the README's YAML did.
- **SUPPORT-02** While a plugin repo has not moved, the check still reads the README's YAML. When a
  game has both, the file is read and the YAML ignored, and the check says which it read for each
  game.
- **SUPPORT-03** Every feature the record marks is `yes`, `partial`, `not_yet` or `not_in_this_game`, and
  nothing else. A score of how much a game supports leaves `not_in_this_game` out of both sides, so
  a puzzle game with no map isn't marked down for it.
- **SUPPORT-04** The record can say the map's type (outline, flat in colour, 3D with tilt) and
  whether it has fog of war, each `yes`, `not_yet` or `not_in_this_game`. A record that says its map
  tilts in 3D while its geometry isn't a 3D mesh fails the check.
- **SUPPORT-05** The record can list what was tested: one row per game version, system (`linux` or
  `windows`) and what it runs in (RetroArch and its core, RPCS3…), each saying how it was tested
  (a verification label) and by whom, `human` or `AI`. Two rows for the same version, system and
  program, or `human` on a row whose label isn't `live_played`, fail.
- **SUPPORT-06** The record can carry the name to show (Ship of Harkinian, not Ocarina of Time) and
  links to the official page of the port or emulator. A link is an `https` address with no user
  name or password, and one whose path ends in a game or archive file (`.zip`, `.rom`, `.iso`,
  `.7z`, `.z64`, `.nes`, `.sfc`, `.bin` and the like, in any case) is refused.
- **SUPPORT-07** The record has a `pictures` field (file name, which tab, caption, text alternative)
  and it is empty: no screenshot of a commercial game is committed anywhere, so the check refuses
  any element in it.
- **SUPPORT-08** The README's support table is generated from the record: a game's README carries a
  block between `<!-- gameslate:game-support:start -->` and `<!-- gameslate:game-support:end -->`
  made from its file, the check fails when it is out of date, and `--write` rewrites it. The top
  README's table is made from the same records.
- **SUPPORT-09** `gameslate-plugin move-support <gamesDir>` moves a README's YAML into the game's
  `support.json` (each true feature `yes`, each false one `not_yet`: it can't know `not_in_this_game`),
  takes the YAML off the README and puts the generated block in its place. Run again it changes
  nothing, and it never overwrites a `support.json` that exists (the file is created, not
  replaced, so nothing can race it). It writes the record first and takes it away again if the
  README cannot be written, so a failure leaves the repo as it was. A README with no YAML and no
  record is reported as skipped, and a game whose YAML names another id than its folder is refused.
- **SUPPORT-10** A new plugin repo starts with `plugin/support.json` and no YAML on its README, and
  its own `support` check passes.

## Stars

The maintainer decided on 2026-12-26: "the stars are worked out from the feature list, never
typed in". One sdk function, `supportStars`, serves the site, the README table and the gap table.

- **SUPPORT-11** A feature is `yes` (1), `partial` (0.5), `not_yet` (0) or `not_in_this_game` (left
  out). A group's share is its features' mean, and the score is the groups' shares weighted Map 50,
  Items 15, Missions 15, Ref 15, Chat 5. A group whose features are all `not_in_this_game` drops out
  and the others are scaled up to fill its weight.
- **SUPPORT-12** The score gives stars: 5 at 95%, 4.5 at 88%, 4 at 78%, 3.5 at 68%, 3 at 56%, 2.5
  at 45%, 2 at 34%, 1.5 at 23%, 1 at 12%, 0.5 for anything above 0, else 0. A score exactly at a
  cut-off earns it; just under does not. The weights and cut-offs are named constants in one module.
- **SUPPORT-13** A game gets 5 stars only with a `playthrough` in its record (a real date, a full
  playthrough by a person, dated 2020-01-01 or later). Without one a game stops at 4.5 whatever its
  score. A playthrough dated after today does not count and the check names it: today is given to
  the function, never read inside the record's schema.
- **SUPPORT-14** Every `not_in_this_game` needs a few words of reason in the record's
  `notInGameReasons`, keyed by the feature's path (`map.controls.tilt3d`); a record with one missing,
  or a reason for a feature that isn't `not_in_this_game`, is refused.
- **SUPPORT-15** `supportStars` returns the stars, the percent, the features that are not `yes` by
  name, and each `not_in_this_game` with its reason. The popup reads "4.5 stars: 91%. Not yet: 3D
  tilt, ..." and shows a percent that never reaches a cut-off the stars did not (rounded down). A game held at 4.5 only by having no playthrough says so: "4.5 stars: 97% (needs a
  playthrough for 5)".
- **SUPPORT-16** A game's README block carries its stars line and lists what is not in the game
  with the reason, made from the same function.
- **SUPPORT-17** Free text in a record is written into the README's block by one escape: white space
  and line breaks collapse to a space, and backslash, `|`, `[`, `]`, `<`, `>` and the backtick each
  get a backslash (the backslash first), in a table cell, the "Not in this game" line, a link's
  label and the game's name in the table, so no text starts a cell, heading, link or tag of its own.
- **SUPPORT-18** No text field holds the block's markers (anything with `gameslate:game-support`),
  so the block can always be found and replaced whole.
- **SUPPORT-19** Every text field has a cap, named in `support-text.ts`: 120 characters for names,
  labels, versions, what it runs in and vitals, 400 for a reason.
- **SUPPORT-20** A link is written from its parsed address. The raw address holds no white space,
  control character, quote, bracket, `<`, `>`, backtick or backslash; its path, decoded (`%2E`),
  without a trailing `/` or `;params`, never ends in a game or archive extension (a bad escape is
  refused); the host has a dot, none at its end, and does not end in `.local`, `.internal` or
  `.localhost`.
- **SUPPORT-21** A game id is a folder name: no `/`, `\`, `..` or leading dot, in the record and
  where the check or `move-support` looks a game up.
