# Game support record

A game's support record: what a player gets, kept as one file in its plugin repo and checked
against the built code (#427, part A). The maintainer decided on 2026-12-26 "go with the data half
as proposed, pictures field empty". Part B (what the website and the app draw from it) is not here.

- **SUPPORT-01** A game's support record is one file, `plugin/<game>/support.json`, read by
  `mabel-plugin support` in place of the YAML at the top of the game's README. A feature it
  marks `yes` that the built code doesn't have fails the check, as the README's YAML did.
- **SUPPORT-02** While a plugin repo has not moved, the check still reads the README's YAML. When a
  game has both, the file is read and the YAML ignored, and the check says which it read for each
  game.
- **SUPPORT-03** Every feature the record marks is `yes`, `partial`, `no` or `na` (not in this game),
  and nothing else. A score of how much a game supports leaves `na` out of both sides, so a puzzle
  game with no map isn't marked down for it.
- **SUPPORT-04** The map's type (outline, flat in colour, 3D with tilt) and fog of war are features
  of the list like any other (`map.outline`, `map.render`, `map.tilt3d`, `map.fog`). A record that
  says `map.tilt3d` is `yes` or `partial` while its geometry isn't a 3D mesh fails the check.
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
  block between `<!-- mabel:game-support:start -->` and `<!-- mabel:game-support:end -->`
  made from its file, the check fails when it is out of date, and `--write` rewrites it. The top
  README's table is made from the same records.
- **SUPPORT-09** `mabel-plugin move-support <gamesDir>` moves a README's YAML into the game's
  `support.json` (each true flag the old 27 map onto an id as `yes`, every other id `no`: it can't know `na`; a `yes` no pack can show carries a `seen` saying it was moved, not looked at again),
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

- **SUPPORT-11** A feature is `yes` (1), `partial` (0.5), `no` (0) or `na` (left out of the
  total). Each feature is worth a fixed number of points: its group's weight divided by all of that
  group's features (Map 50, Items 15, Missions 15, Manual 15, Chat 5, so a Map feature is worth
  50/32), whether or not the game has it. The score is the points a game earns over the points of
  the features it has: a feature the game doesn't have (`na`) leaves the total, and nothing is
  scaled up to fill its group, so the others are worth what they always were. A record with no `na`
  scores as it did under the old rule (the groups' mean shares, weighted); one with `na` can score
  a little differently. A group whose features are all `na` has no points in the total. Held by:
  `support-stars.test.ts`.
- **SUPPORT-12** The score (points earned over points possible, SUPPORT-11) gives half a star
  for every whole 10%, always rounded down: 4 at 80%, 3.5 at 70%, and 78% is 3.5. A score exactly at a
  step earns it; just under does not; under 10% is none. The weights and the step are named constants in
  one module. _(the maintainer, 2027-01-01: "round down only, no round up, a 78% score is not 4 stars,
  but 3.5"; until then 4 began at 78%)_
- **SUPPORT-13** A game gets 5 stars only with a `playthrough` in its record (a real date, a full
  playthrough by a person, dated 2020-01-01 or later). Without one a game stops at 4.5 whatever its
  score. A playthrough dated after today does not count and the check names it: today is given to
  the function, never read inside the record's schema.
- **SUPPORT-14** Every `na` needs a few words of reason in the record's `notInGameReasons`, keyed
  by the feature's id (`map.tilt3d`); a record with one missing, or a reason for a feature that
  isn't `na`, is refused.
- **SUPPORT-15** `supportStars` returns the stars, the percent, the features that are not `yes` by
  name, and each `na` with its reason. The popup reads "4.5 stars: 91%. Not yet: 3D
  tilt, ..." and shows a percent that never reaches a step the stars did not (rounded down). A game held at 4.5 only by having no playthrough says so: "4.5 stars: 100% (needs a
  playthrough for 5)".
- **SUPPORT-16** A game's README block carries its stars line and lists what is not in the game
  with the reason, made from the same function.
- **SUPPORT-17** Free text in a record is written into the README's block by one escape: white space
  and line breaks collapse to a space, and backslash, `|`, `[`, `]`, `<`, `>` and the backtick each
  get a backslash (the backslash first), in a table cell, the "Not in this game" line, a link's
  label and the game's name in the table, so no text starts a cell, heading, link or tag of its own.
- **SUPPORT-18** No text field holds the block's markers (anything with `mabel:game-support`),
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

## The feature list

The maintainer decided on 2026-12-26 (issue 427): 66 ids, each its own entry, every one required.

- **SUPPORT-22** The sdk holds the list once (`support-features.ts`): 66 ids, each with a label, a
  group and its place in the order. Map has 32 (looks 11, live 5, actors 8, places 8), Items 9,
  Missions 8, Manual 14, Chat 3. A record's `features` is an object keyed by id, each `{ state, note?,
  seen? }`. An id left out fails the parse and names it, and so does one not in the list. Each id
  says whether a pack can show it (`readFromPack`); seven can, and the check holds the file to them.
- **SUPPORT-23** The README's old 27 flags map onto ids as data in `support-legacy.ts`; `move-support`
  writes the new format, with every id that has no old flag as `no`. A record is read back as the
  old flags the code check compares (`yes` and `partial` are true), so a `partial` feature the pack
  has passes.
- **SUPPORT-24** A `partial` needs a `note` in words for players. A `yes` on an id no pack can show
  (`readFromPack` false) needs a `seen` saying where it was looked at, until the proof check is on
  (SUPPORT-33): a `proof` (SUPPORT-30) then stands in for `seen` on a `yes` or a `partial` that
  code can't count. What the app gives every game (`map.notes`, `map.follow`) is filled in as
  `yes` by the sdk, and a file may not say otherwise.
- **SUPPORT-25** `supportGroups` lists every id by group in the list's order, `na` left out; a `no`
  reads "not yet", a `partial` shows its note, and each group is counted ("Map 27 of 32").
- **SUPPORT-26** `move-support` does not stop on a YAML with `items: partial`, which has no words
  for a note: it writes that `partial` with an empty `note`, moves the README as for any game, and
  lists the id ("<game>: items.carried") as to be filled in, at the end of the run. The check still
  refuses the record until the note is written (SUPPORT-24).
- **SUPPORT-27** A `note`, a `seen` and a reason in `notInGameReasons` are read by players on the
  website, so the check refuses one that names a file (`support-file.test.ts`, `map.json`; a name
  like Next.js is not one), a spec id (`SUPPORT-24`: a prefix of this folder's criteria, so DK64-2
  is not one) or a working word (`headless`, `fixture`, `vitest`, `ui:demo`, `spec-trace`), and
  says which. A note that trips it is to be reworded for players, not argued with.
- **SUPPORT-28** The map's `map.render` is labelled "Picture of the rooms", for what it is (the
  Render view: the rooms drawn as a picture), not "Map drawn", which a game with an outline map
  read as "Map drawn: not yet". Every list, block and check that names it uses that label.
- **SUPPORT-29** `missions.timeline` is one entry, labelled "Timeline or best results", so it fits
  both a game's timeline (Majora's Mask's three days) and a list of best results per level
  (Doom). One entry, not two, because the record's 66 ids are fixed (SUPPORT-22) and the old
  `panels.timelines` flag the code check compares is one flag.

## Proof

The maintainer decided on 2026-12-31 ("perhaps we need documented proof or a reference test for
each point then? so its harder to game?"): a mark code can't count carries its proof, and with no
proof it reads `no`. This part holds the proof's shape and the function that applies it. The
score does not use it yet (SUPPORT-34): a repo meets the check when it takes the sdk that turns it on.

- **SUPPORT-30** A feature's entry may carry a `proof`, optional so a record without one still
  loads. It is `{ kind: 'test', file, name, ranWithPlayersDisc? }` or `{ kind: 'look', date, on:
  { point, device }, by, pluginVersion }`, and nothing else: another kind, or a key the kind
  doesn't have, is refused, naming the id. Held by: `support-proof.test.ts`.
- **SUPPORT-31** A test proof's `file` is a plain path inside the repo (no `..`, no leading `/` or
  `~`, no backslash) and not a picture; `name` is the test's exact name. A `ranWithPlayersDisc` is
  `{ date, pluginVersion }`: a real day and a version written `x.y.z`.
- **SUPPORT-32** A look proof's `date` is a real day, `pluginVersion` is written `x.y.z`, and its
  `point`, `device` and `by` are read by players, so they are held to SUPPORT-27's rules for
  `seen` (no file, spec id or working word) and may not name a picture file either: no screenshot
  of a game is committed (SUPPORT-07).
- **SUPPORT-33** `markWithProof` returns the mark the rules give: a `yes` or `partial` with no proof
  reads `no`, and says why; what the app gives every game and what the code already reads from the
  pack (`readFromPack`) need none; `no` and `na` stay as they are.
- **SUPPORT-34** The score does not read proofs: a record with none scores the same as before this
  change. `applyProofs` returns the record with every mark as `markWithProof` gives it, for the
  caller that has the check on, and the stars read that.
- **SUPPORT-35** A test proof holds only when the injected reader (`file` and `name` in; `exists`,
  `skipped`, `game`, `needsPlayersDisc` out) says the test exists, is not skipped and belongs to
  this game; any of the three failing reads `no`, naming which. A test that needs the player's own
  disc holds only with a `ranWithPlayersDisc`.
- **SUPPORT-36** A proof older than a change to what it proves reads `no`: a look's `pluginVersion`,
  and a disc test's recorded `pluginVersion`, must not be older than the version in which the
  feature last changed (given by the caller). An ordinary test is run by every check and has no
  age.
- **SUPPORT-37** A look holds only when its day is not after today (given to the function) and its
  words pass SUPPORT-32 when the function reads them again, for a record built by hand rather than
  parsed.

## Counted marks (#1284, step 2)

The maintainer, 2026-12-31, on the stars: "the sum is fine, as long as you cannot game that." What each
mark means is written in the ticket's tables; this part is the code that counts them from the pack.

- **SUPPORT-38** `countedMarks` (sdk) gives, for each id a pack alone can settle, the highest mark the
  pack supports: `yes` at 80% or more of the things of that kind, `partial` at 10% or more, `no` below
  (`markForShare`: 8 of 10 is `yes`, 79 of 100 is `partial`, 1 of 10 is `partial`, 9 of 100 is `no`,
  nothing to count is `no`). It counts against what the pack lists: the game's own totals are not
  declared yet. It reads nothing from disk.
- **SUPPORT-39** The six ids the check compared as something or nothing (`items.carried`,
  `missions.main`, `missions.side`, `missions.collectibles`, `missions.timeline`, `chat.suggestions`)
  take their flags from `countedMarks`, with the same results as before, and now tell `yes` from
  `partial`: a record that says `yes` where the pack shows only `partial` (a walkthrough with no main
  missions; one or two chips) fails, naming the id. The seventh, `map.tilt3d`, stays held to the map's
  geometry. A walkthrough with no missions is a half in every game, and `objectives` alone gives a half
  at most. For a support.json record a `partial` (which is `main: true` to the code check) stands on
  either; only a README's YAML keeps the old flag, true for missions or objectives and not for a
  walkthrough. Three different questions of at least 10 characters each make `yes` for chips (two that
  read the same are one).
- **SUPPORT-40** The other ids `countedMarks` gives (`map.nextMarked`, `items.counts`, `items.level`,
  `items.gamePictures`, `items.details`, `items.whereToFind`, `items.showOnMap`, `missions.walkthrough`,
  `missions.showOnMap`, `ref.controllerPicture`, `ref.onScreen`, `ref.moveButtons`, `ref.enemyFilters`,
  `ref.storySoFar`, `ref.backstory`, `ref.people`, `ref.fillsInAsYouPlay`, `chat.knowsYourGame`) report a
  record that claims more than the count as a note on the check's result (`notes`), never a problem, but for a record on the full list (SUPPORT-51). So
  does a record that marks less where the count has a share to say so. A `na` is not compared.
  What the count reads, so that it cannot be raised with nothing new to see:
  a summary of at least 15 characters and a place of at least 8 (a thing with only a pin has a place);
  `items.counts` counts a health or magic counter that has a `max` (the vitals bar, SUPPORT-59) and a counter drawn in a layout or the top row, as a slot's count (the item in a
  slot), by the level progress, or as another shown counter's `max`; `items.level` counts a level
  drawn as a counter by its label, whole words (a half at most: only `levelProgress` gives a yes); with no manual the app draws
  the Reference as it is, so `ref.controllerPicture` reads the sections that name a pad, and the ids
  that need a page's kind (`ref.moveButtons`, `ref.people`, `ref.backstory`, `ref.storySoFar`,
  `ref.fillsInAsYouPlay`) are left out; `ref.people` counts the entries with a portrait, and is left out when
  the page has entries but none has one (can't tell); `ref.fillsInAsYouPlay` counts every entry of a
  people page but those of the how-to-play page (SUPPORT-57), and the story so far, that wait (never the
  backstory), and an enemies' page of `actorNotes` that does not name every one is a half at least;
  a `revealWhen` or `when` that holds on an empty save (a missing counter read as 0, a missing flag
  as false, a missing flag set as unset: SUPPORT-60) is not waiting; a pack's named conditions (`{ ref }`) are resolved first; only filters on the enemies'
  page are enemy filters.
- _SUPPORT-40a (not built: #1284 step 3) A pin no built map holds counts as opened for `items.showOnMap`
  and `missions.showOnMap`._
- _SUPPORT-40b (not built: #1284 step 4) A short list passes as the whole, as there is no total yet._
- **SUPPORT-41** What the app gives is one list, `APP_GIVES_IDS` (the sdk's own `appGives` ids; `map.rotate`
  is not among them, a game's file says whether its map turns), and `countedMarks` marks each `yes`: a builder cannot mark them otherwise unseen. A record's
  `no` there is a note.
- _SUPPORT-42 (not built: #1284 step 3) The 17 ids a built map settles are counted from a file of counts the build writes._
- _SUPPORT-43 (not built: #1284 step 4) The marks of the 66 read the totals a record declares (SUPPORT-49 has the place for them).
  Until then `chat.hints` (its hints are a registry file, not the pack) and the ids that need a total are not counted._

What the count still got wrong, from a run over all 14 pinned plugins (73 games) against marks given by
hand by someone who built none of them (#1320):

- **SUPPORT-56** The count never writes a mark upward by itself: a record it is compared with comes out
  as it went in; a record of an id held to the count (`FAILING_IDS`) that is above a count of `partial` gets
  exactly one problem naming the id, a record equal to or below the count gets none, and one below it a note at most.
- **SUPPORT-57** The how-to-play page is told by its page, not by an entry: a people page whose manual
  title, Reference section id or section title begins with "how to play" (or is only "how") is the how-to-play
  page; a title that has the words elsewhere ("Characters: how to play as each") is not. None of the page's
  entries counts as a person or as one that waits. An entry titled "How to play ..." on any other page is
  an entry like the rest.
- **SUPPORT-58** `ref.moveButtons` reads the controls pages too. With no moves page in the manual, the controls pages' entries are all it
  has and it is `partial` at most, never `yes` (the lead, 2027-01-02): `no` when no entry names buttons. Where a game has a moves page, the
  moves are what is counted (a moves entry with no buttons counts against), and from the controls pages only the entries that name
  buttons (a sequence or a row with buttons), each a move with its buttons; a controls entry with no buttons is not counted, for plain
  text on the controls page is no fault of the moves (the lead's ruling, 2027-01-02: moves 8 of 8 and a controls page of 7 of 16 is a `yes`).
- **SUPPORT-59** `items.counts` counts the vitals bars: a health or magic counter is shown by the Inventory's
  bar whether or not a layout draws it, when the bar would draw it: it has a `max`, a number above 0 or the id
  of a counter of the catalogue (`vitalsFor` draws no bar without a maximum). Whether the state reports it is
  not in the catalogue, so it is not read.
- **SUPPORT-60** A condition that holds on an empty save is not waiting: a new save reads each flag set
  it names as all unset, so `{ not: { bit } }` holds, and a bit alone still waits. This is the question of
  whether an entry waits for the save (`ref.fillsInAsYouPlay`, `ref.storySoFar`) only: the full count's
  hidden count (SUPPORT-50) reads a flag set no state streamed as unknown, as the app does (TEMPLATE-24), so
  `{ not: { bit } }` there is still hidden, as it was.
- **SUPPORT-61** What the count leaves out is said in the check's output (`notCheckedLines`): with no
  manual, the Manual ids that need a page's kind (`ref.moveButtons`, `ref.storySoFar`, `ref.backstory`,
  `ref.people`, `ref.fillsInAsYouPlay`), and `ref.people` when no entry of a people page has a portrait,
  each by the ids the record answers, with the reason.
- **SUPPORT-65** `map.people` and `map.peoplePictures` count two people's pins at one spot of one floor as
  one person when one's `hiddenWhen` is the `{ not }` of the other's (a seller's plain word before you meet
  them, their name after): the name shown after the meeting (the pin whose `hiddenWhen` is the `{ not }`) names both, so two sellers who
  are both "Shop" before it stay two. Two people side by side, or at one spot with
  conditions that don't shut each other out, stay two (#1584). The counts of items and ship parts are not
  looked at by this rule.
- _SUPPORT-61a (not built: #1320, needs a design of what a game's total is) One entry or a short list is
  enough for a yes (`missions.side`, `items.carried`, `items.counts`, `chat.knowsYourGame`,
  `missions.collectibles`, `missions.main`); an icon on each enemy makes `ref.people` a yes; `items.counts`
  counts hidden counters; `items.showOnMap` counts what enemies drop._

## The full list (#1346)

The maintainer, 2026-12-31: "we document every little feature in the json spec and that when you go to
look to flesh out a game support, its there in the spec". The list of 66 leaves out much of what the app
shows (the game's logo, an overworld map, pictures of bosses and of characters). The lead, the same day,
on the draft: "The look" is a part of its own and scored in the Manual's points; a feature that is part
of another isn't charged for twice; a number with no known total never earns a yes. The five weights
and the step stay the maintainer's.

- **SUPPORT-44** The sdk holds the full list once (`full-list/`): 97 features, the 66 ids of SUPPORT-22
  and 31 more. The Map has 44, Items 11, Missions 14, The look 3, the Manual 21 and Chat 4. Each has a
  label, one plain sentence saying what a player gets, how it is counted (a share of what, and whether
  the whole is the game's own number), and when "not in this game" is a fair answer, or that it never
  is. The sentences pass SUPPORT-27's rules for words players read.
- **SUPPORT-45** A record says which list it answers. With no `featureList` it is read as before: the 66
  are required, and any of the 31 may be answered beside them, so a game can fill them in one by one and
  a repo that hasn't is not refused. With `featureList: 2` all 97 are required, and one left out is
  named. What the app gives every game is filled in either way. A game takes `featureList: 2` in the
  next work done on it, so that what is missing is the list that work follows; never all games at once.
  _(the maintainer's direction to be granular, 2027-01-01)_
- **SUPPORT-46** The stars, the website and the README's block go on reading the 66 until the lead turns
  the full list on: a record scores the same with the 31 answered or not. `fullListPercent` gives the
  score on the full list, by the same five weights, for setting the two side by side: The look shares
  the Manual's 15 points, what the app gives every game earns nothing, and an id with no answer is `no`.
  When the website comes to show counts, it shows the numbers; the names of what is missing stay in the
  record, and a boss's or a person's name is shown only behind its spoiler switch. _(the lead, 2026-12-31)_
- **SUPPORT-47** "Not in this game" has a fixed list of reasons (`full-list/not-in-game.ts`), and each feature names
  those that fit it, or none when every game could have it. In a record with `featureList: 2`, and for any
  of the 31, a `na` gives one of them word for word; an older record's `na` on the 66 keeps its own words. A
  reason is about the whole game, so every feature that takes it has to be `na` with it: pictures of the
  enemies, the bosses or the people, and tips on them, are `na` only when they themselves are. "The game has no picture of any", and
  any other reason by which things are there and only lack something, needs a `proof`.
  "Every fight starts by
  chance, and no enemy of the game walks about" is for the Map's four enemy features alone, all of them together and each with a
  `proof`; the Manual's pages go on being asked for. It is about the whole game: where some enemies walk about, those
  features are `partial` or `no`. It is refused where a built map marks an enemy; enemies only a live state shows are not seen
  by the check, and the proof stands for them. What a side quest
  gives you and how far along it is are `na` only when `missions.side` is, in every record. A game with no Map at all (a puzzle
  game) marks every one of the Map's `na` (what the app gives stays `yes`). _(the maintainer's rule: reasons come from a fixed list, never free text)_
- **SUPPORT-48** What a game can give the app is read from the contract's own schemas, words of closed
  lists included (a kind of manual page, a kind of picture). Each field is named by a feature of the
  full list or stands on the exempt list (`testing/exempt-fields.ts`) with a reason, never both. A
  field nobody named fails the test by its path; so does a name whose field is gone, and a kind of
  schema the test can't read. Each exempt field is written out. A whole level is left out only when it
  is geometry or how a file is written, with its reason and the number of fields it has: one more
  there fails the test. The features' own starred names (`testing/feature-levels.ts`) carry their number too.
- **SUPPORT-49** An entry can carry its count: how many there are, of how many, where the game's own
  total comes from, and the missing ones by name (each, or at least ten of a wide gap). The state can't
  claim more than the count allows by SUPPORT-38's shares. While nobody knows the game's total the
  count has none, reads "Mabel has 28, the game's total isn't known", and is a half at most. A `yes` or a
  `partial` on a share always carries its count in a record with `featureList: 2`, and for any of the
  31. One on the 66 in an older record is left as it is. Where the whole leaves some out (collectibles
  that say no place), the count says how many in `leftOut`.
- **SUPPORT-50** `countFullList` (sdk) counts what a pack and its built maps show, and names what is
  missing. A picture counts when the app would find it: the Map, a card and the count ask one function
  (`map/pin-picture.ts`). With no built maps, what needs them is not counted, never "none". A chapter or a step
  counts as hidden unless its `revealWhen` holds on an empty save, as the app hides it; a quest only when its own, its section's or
  its availability waits. A boss in the enemy list and in a Bosses section is one. Where the pack
  declares no enemy list (`actorNotes.reference`), an enemy of the built file has a page only when the pack wrote an entry of
  its name, and the picture is that entry's; the Map's pictures are counted as ever. A list is opened by a count only
  when Items draws that count. Collectibles are counted over the rows
  that say a place, and one opens the Map by a pin only when a built map holds that pin. The others are told by number in the count, and the check holds that number, so a place left off is never lost from sight.
- **SUPPORT-51** The support check compares a record with what the code finds. Of the counts of SUPPORT-50,
  for the 31, for an entry that carries a count and for every id of a record with `featureList: 2`, it refuses a wrong number, a total
  below what Mabel itself lists, a mark above the count, and a `na` on something the code lists. Of the marks the pack
  alone settles (SUPPORT-40), a record with `featureList: 2` is refused one that is too high. For an older record both are
  notes on the 66, but for the six of SUPPORT-39. `support --maps <folder>` counts the built maps too, and then every mark
  above SUPPORT-50's count is refused, whichever list the record answers; a folder that isn't there is refused. It says, by
  name, which marks it could not check (they need the built maps) and which no code counts, and how many a count leaves out, of a `yes` too.
- **SUPPORT-52** `mabel-plugin open-list` prints what a game doesn't have yet, feature by feature: how
  many, the missing ones by name, what needs the game's total found, what an unanswered one can say,
  any mark that is higher than SUPPORT-50's count, which it ends on 1 for, and how many a count leaves
  out. With `--maps` it counts the built maps too. What a game
  leaves out on purpose stays `no` or `partial`, and the note that says so is printed with it, so nobody adds it back
  by mistake. The build and add-game skills start from it.
- **SUPPORT-55** After the open ones, `open-list` prints what is marked `yes` and may still lack something, for a `yes` on a share
  starts at 80% (SUPPORT-38), in two parts. "Yes, with something missing" holds each one known to lack something, with its count
  and the missing ones by name. The count is the code's where there is one, else the record's. Where the total is the game's, the
  record's names are added to the code's, each once, while both have the same number, for the code sees only what Mabel lists. What is missing and
  not named is said as a number. "Yes, with no count or no total" has a line for each of the rest until it is known to have all,
  with what would settle it: `--maps`, a count by hand when the maps were given, that Mabel lists none, or the game's own total.
  The first line counts the open ones and both parts, and each part says in its own
  lines what it means. Marks, stars and what the command ends on don't change. _(2027-01-01, #1435:
  Metroid Prime's pictures of the enemies were a `yes`, and nothing named the four without one)_
- **SUPPORT-54** `support --maps <folder>` also follows the built maps' links. It refuses a game where a pin's link leads to no pin of
  its own floor, the only place the card looks, and says whether that is a place, a pin of another floor or nothing. A way
  out to a place with no built map it says by name and doesn't refuse: a build of one disc of several has them, and a tap there opens
  its card. The app never refuses a player's maps for either. _(2027-01-01, mabelguide-ps1#20: 458 ways out of two games
  named their place in a link, and a tap opened nothing)_
- _SUPPORT-53 (not built: #1372) A plugin's release runs `support --maps` on the games it releases, and a mark higher than
  the code finds stops it._
