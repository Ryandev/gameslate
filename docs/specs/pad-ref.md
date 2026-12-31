# Ref: the game's controller (#537)

Ref's How to Play opens on a drawing of the game's own pad, a line from each button to what it
does, as an old manual drew it (the maintainer, 2026-12-25: "old game manuals would have a picture
of the controller and lines coming off telling you what each button was for"; on the mockup: "it
would be nice to be able to tap on each button for all the details … shoulder button labels are
drawn above, not to the side, 'd-pad' not directional pad, and the n64 controller is 'a little
off' for the shape of it"). Criteria 01 to 11 are the ticket's, in its order. The sdk holds the
data and the joins (PADREF-12 to 22); the drawing is the web's (PADREF-01 to 11 and 28 to 31).

- **PADREF-01** A row with buttons is joined to them on the pad; a button with no row has no line
  and is faint. (The join is PADREF-12, the faint button PADREF-14; buttons sharing a line share a
  label: PADREF-30.)
- **PADREF-02** Every button that does something can be tapped, on the pad and on its label or
  row, and shows all its uses in one box right under the pad, on an iPad and a phone alike; the
  tapped button lights up, the other labels step back in the muted ink (4.5:1), and a tap on a
  row far down the list brings the box into view. A second tap closes it. (Which buttons can be
  tapped is PADREF-14.)
- **PADREF-03** Shoulder buttons are labelled above the pad, not at the side. The label is
  "D-pad". (The sdk's pads say both: PADREF-16.)
- **PADREF-04** No line crosses another line or another button, and no text lies over the
  drawing, from the pads' data (a unit test on the drawn geometry) and on the drawn page
  (`tools/ui-check-pad.mjs`, PADREF-31; every pad with every button in use: `ui-check-pad-phone.mjs`).
- **PADREF-05** The picture's text is at least 14 px, tap areas at least 44 px: the labels, rows
  and areas are padded to 44, a letter drawn on the pad is sized up so it is 14 px once the pad is
  scaled, and on a phone the pad takes the card's whole width (PADREF-29).
- **PADREF-06** A button with several uses shows its plain use and a count ("+2 more"). (The
  count and the plain use are PADREF-13.)
- **PADREF-07** Uses follow the spoiler level and `revealWhen` as their entries do: a move not
  learnt is neither shown nor counted, whichever level. A move that waits only for an item is
  PADREF-100's.
- **PADREF-08** An entry with several sets of moves (Sonic Unleashed by day and by night) gets a
  switch above the pad, its buttons wrapping on a phone. Which entries are one set is PADREF-25:
  entries under a section's `pad` merge onto one pad; an entry naming its own `pad` is a set of its
  own, plus the shared ones, and two such sets are switched between, never merged.
- **PADREF-09** A button underneath (the N64's Z) is dashed, its line too, and says
  "Underneath"; second-row shoulder buttons show behind the first. (The pads say which: PADREF-16.)
- **PADREF-10** A screen reader gets the same list of buttons and uses, and the keyboard reaches
  each button: each label (or, on a phone, row) is a button named by its button, plain use and
  count, the drawing is hidden from it, and the box is a polite live region.
- **PADREF-11** The drawings are ours, but each pad's outline and where its buttons sit are traced
  from a scan, a photo or a drawing whose licence allows it, named with its licence in
  `THIRD_PARTY_NOTICES.md` (the N64's since 2026-12-26, the others since 2026-12-31: drawn by hand,
  they had shared one body): no logo, no maker's name or colours (the
  drawing's colours are the app's tokens, none of its own; its text is only button letters). The
  four PlayStation shapes only label buttons, never decorate.
## The contract (an sdk minor)

- **PADREF-12** A Ref entry's rows take optional `buttons` (ids on the pad, or a group's id such
  as the N64's `C` for all four: PADREF-27), `with` (PADREF-24), `when` (PADREF-23) and `short` (a
  few words for the line), and an entry or a section takes `pad` (`n64`, `ps`, `xbox`, `gamecube`
  or `dreamcast`; the entry's wins over its section's). A row's uses are joined to its buttons: the
  list of uses has one use per row, and each button has the uses of the rows naming it. No new
  field says which entries share a pad: PADREF-25. A row names at most 16 buttons, each id at most
  24 characters. A plugin that uses `pad`, `buttons`, `with`, `when` or `short` sets `minSdk` to
  the sdk that ships this change (SETTINGS-65): the schemas are strict, so an older core refuses
  the whole pack.
- **PADREF-13** A button's uses give their count and its plain use: the first use with no `when` and
  no `with`, or the first use when all have one.
- **PADREF-14** The buttons that can be tapped are those with at least one shown use; the rest
  are faint (their letter or symbol, never their outline: PADREF-98). The N64's four C buttons share one tap area, which opens all four.
- **PADREF-15** The pads are core data: six of them (`n64`, `ps`, `xbox`, `gamecube`,
  `dreamcast`, `snes`), each with its buttons' ids, its drawing, a route for each line and the side of
  its label. No pad or button carries a game's id.
- **PADREF-16** Every pad's shoulder buttons are labelled on top, the D-pad is called "D-pad",
  and a button underneath or behind the others says so in its `layer`.
- **PADREF-17** The pack check refuses a row's button its pad doesn't have, a row with buttons
  where no pad is named, and a button named twice in one list of a row; a button is one message,
  however it is wrong.
- **PADREF-18** An entry with no `pad` draws as it does today: rows without `buttons` or `when`
  are no change, and no entry or section needs a pad.
- **PADREF-19** Every pad's lines are drawn clear of each other and of the buttons: each route
  starts at its button and ends on the edge of the drawing's box, and no two routes cross.
- **PADREF-20** Each tap area on a pad is at least 56 units across (44 px with the pad 316 px
  wide), and none lies over another.
- **PADREF-21** The words a row's `when` may hold are a closed list, the same for every pack:
  held, tapped twice, tapped fast, in the air, flying, in water, with a direction, standing still,
  running, crouching, aiming, in battle, in a menu, holding something, at the right spot, pressed
  in, pressed again (PADREF-36). A word outside it is refused.
- **PADREF-22** A row's `short` is a few words (40 characters at most); a longer one is refused.
- **PADREF-23** A row's `when` is a list of 1 to 3 of those words, none twice: a move can be held
  and with a direction. A bare word, an empty list, four words or a repeated word is refused.
- **PADREF-24** A row's `buttons` are what you press, any of them doing it; its `with` are the
  buttons held meanwhile, checked against the pad and never also in `buttons`. A row with `with` is
  listed under both its buttons, each naming the other, and is no button's plain use. The pack
  check refuses a `with` the pad lacks, one also pressed, and `with` without `buttons`.
- **PADREF-25** Entries under a section's `pad` merge onto one pad. An entry naming its own `pad`
  is a set of its own, plus the shared entries; several such sets are never merged (Sonic by day
  and by night). A section with no `pad` and no entry with one draws no pad.
- **PADREF-26** The words on a pad's line are the row's `short`, else its label, else the entry's
  title when the label only names a button (by its id or its name) or is "How". The pack check
  refuses a row whose label is only its button's name and that has no `short`.
- **PADREF-27** A group's id in `buttons` or `with` (the N64's `C`) is all the group's buttons,
  and the pack check accepts it where the pad has that group.
- **PADREF-28** Buttons pressed together read "L1 + R1", not "L1 while holding R1", unless the
  row's `when` says `held` ("Holding R1"); any of several buttons reads "L1 or R1"; a whole group
  reads as its name ("C buttons").
- **PADREF-29** The pad is drawn wide (labels in two columns, shoulder labels above, lines between)
  from 696 px; narrower it is drawn alone at the card's whole width (the card's padding is
  crossed, so 360 px keeps 316 px of pad) above a list of rows, each led by the button's own
  letter or shape, with the box between pad and list.
- **PADREF-30** Buttons whose lines end at the same place share one label and one line ("Left and
  right C"); a tap on it opens its group, each button with its own words.
- **PADREF-31** The drawn page is checked offline (`tools/ui-check-pad.mjs`): no two lines cross,
  no label lies over the drawing or a line, labels, rows and areas are 44 px, text 14 px, a faded
  label 4.5:1, at iPad landscape and 360 px, in both engines.
- **PADREF-33** A row takes `needs` (1 to 6 item ids): what a move takes, **all** of them (swimming
  takes three relics); a move with another way is another row. The pack check refuses an item the
  catalogue lacks, as an entry's `needs`. A row with `needs` is no button's plain use (PADREF-38).
- **PADREF-34** A row takes `revealWhen`, a condition, as an entry does: until it holds the row is
  withheld, neither shown nor counted nor on its button (PADREF-07), whichever the spoiler level,
  but for a row that waits only for its own `needs` (PADREF-100). The text list of an entry's rows holds it back too (the web drops
  a row whose `revealWhen` is unmet or unknown), one with `needs` as well: the list has no place to say them.
  The pack check reads it like any condition. `padUses` takes a view of each row for it.
- **PADREF-35** A row takes `also`: 1 to 4 plain needs that are not collected things ("a shield in
  that hand", "MP", "deep water"), each 1 to 40 characters. They are always shown and never a
  spoiler. A row with `also` is no button's plain use (PADREF-38).
- **PADREF-36** A row's `when` takes one word more: "pressed again" (a second jump, changing
  back).
- **PADREF-37** A row takes `sequence`: 1 to 8 steps of the motion before the press in `buttons`,
  drawn as an entry's `sequence` is. A row's step is one of `a`, `up`, `down`, `left`, `right`,
  `forward`, `back`, `up-forward`, `down-forward`, `up-back`, `down-back` (the last six relative to
  the way the player faces; case ignored; and the four C buttons, PADREF-97), the one vocabulary the web draws as arrows, handed to it lowercased (`Down-Forward` comes out
  `down-forward`); another
  word is refused for a row. An entry's `sequence` is left as it was (any word: a pack may name
  a note the web prints as text). The pack check refuses a row with `sequence` and no `buttons`.
- **PADREF-38** A row with `needs` or `also` is never a button's plain use (PADREF-13); when every row of a button has one, the plain use is
  the button's first row, as PADREF-13 says for rows that all have a `when`.
- **PADREF-39** A row's `needs` are named as far as the spoiler setting allows, as anywhere else:
  a needed item not found is "?" when hidden. The page never prints the item's id, or any stand-in
  for its name, where it may not show the name: the text of a hidden need is exactly "?" and
  neither it nor any attribute of the page (a title, an aria name) holds the id or the item's
  label. An item the catalogue lacks is "?" too, at every level. `also` is shown at every level.
- **PADREF-40** A use shows its `sequence` as arrows before its button, and its `needs` and `also`
  on its line in the box under the pad (PADREF-41 to 46).

- **PADREF-53** A row takes `withDirection` (#540): the way a held D-pad is held, one of `up`,
  `down`, `left`, `right`, `forward`, `back`, `up-forward`, `down-forward`, `up-back`, `down-back`
  (case ignored, handed to the web lowercased; `a` is not a direction). Castlevania's "Cross +
  D-pad" is `down` on foot and `up` as the wolf. A held D-pad with no `withDirection` stays valid.
- **PADREF-54** The pack check refuses a `withDirection` on a row with no D-pad in `with` (widened
  by PADREF-66 to `buttons` too); other `with` rules are unchanged. A word outside PADREF-53's is refused by
  the schema.
- **PADREF-55** A `PadUse` carries `withDirection` (lowercased) when its row has one, and leaves it
  out when not, so the web can draw it.
- **PADREF-66** A row whose `buttons` hold the D-pad takes `withDirection` too (#540): Castlevania's
  Duck (down) and Save and Warp (up) press the D-pad by itself, so there is no `with` to put it
  in. The word is checked as PADREF-53's; a row with the D-pad in `with` is as before.
- **PADREF-67** The pack check names both fields when a row has a `withDirection` and neither
  `buttons` nor `with` holds the D-pad, and a `PadUse` of a D-pad-in-`buttons` row carries its
  direction (lowercased) beside `buttons`, so the web can caption the arrow "hold" or "single tap".

## The web half: needs, motions and sets in the box (#540)

The box under a tapped button is a component of its own (`PadPanel`: a pad, its entries, the spoiler
views), so a manual's Controls page embeds it as it is.

- **PADREF-41** In a use's line each needed item is one chip, in the pack's order, named by the
  page's spoiler path (the item's own view: found, the reveal, the level, Reveal on it): the name
  when it may be shown, else exactly "?". Nothing else stands in for the name.
- **PADREF-42** A row with three needs is one use, not three; its `also` words are chips of their
  own beside the items, shown whatever the level and whatever the items show.
- **PADREF-43** A row's `revealWhen` is read as the page reads any reveal: it holds the row back
  unless it is met, whatever the level, and unknown never reveals; a row that waits only for its own
  `needs` is PADREF-100's. A row held back is not in the
  box, the count ("+1 more") or the plain use, and a set whose every row is held back draws no pad.
- **PADREF-44** A use's `sequence` is drawn with the arrows spells use (`Sequence`) ahead of its
  button's name; `forward`, `back`, `up-forward`, `down-forward`, `up-back`, `down-back` are
  arrows too, each named for a screen reader ("forward"), and a word the arrows lack is printed as
  text, as for a spell. A use with no motion draws none.
- **PADREF-45** "pressed again" is a double tap: the press's picture twice and the caption "double
  tap" (PADREF-56, PADREF-57).
- **PADREF-46** Entries naming their own pad are sets (PADREF-25): the switch lists each by its
  entry's title ("On foot", "As a bat"), and a tap swaps the pad and its uses.
- **PADREF-47** The page names a need by the item's spoiler view: found or revealed is shown; the
  level "everything" shows it; otherwise "?" (unknown is shown, as for any find). A row's reveal
  that is unknown or unmet holds the row back, but as PADREF-100 has it.
- **PADREF-48** The drawn pad and its box on a phone (390 px) keep every tap area at 44 px, the
  labels at 14 px and the need chips readable (4.5:1), proven offline on the built page
  (`tools/ui-check-pad.mjs`).

## Pale pages, either of, held, motions' lines (#540)

- **PADREF-49** What the pad writes beside its drawing (the labels, the rows, the lines) is in the
  page's own ink wherever the card or page is pale: a game's `data-frame='page'`, a manual's paper.
  Every word is 4.5:1 on it, on the darker end of a gradient page too, measured from the real
  styles on a dark card, a lavender page and a gold page (`tools/ui-check-pad-phone.mjs`). The
  drawing and the box keep their dark surfaces and light ink; the drawing's letters are read on
  their buttons' fills, and the demo run's own "text on the gold page" check passes on the page
  (the same check, run offline).
- **PADREF-50** A button's picture in a row on a phone shows whole: a shoulder button's, drawn off
  its tap area, is framed on its shapes (L1, L2, R1, R2), checked on the built page.
- **PADREF-51** A use of either of two buttons with a held one reads "(Square or Circle) + D-pad",
  never all three as if pressed together; one button reads "L1 + L2", unchanged (PADREF-28). The
  box's left column draws the button pictures and the arrow of a held D-pad's direction instead of
  these words (PADREF-56 to PADREF-58); the words stay on the cell for a screen reader.
- **PADREF-52** Opening a button's box scrolls it into view only when its top is off the screen: a
  long box no longer carries the pad out of sight. A line starts at its button's edge: the buttons
  are drawn over the lines' start, never the lines over a button's symbol.

## Pictures, not names, in the box; the shoulders (#540)

- **PADREF-56** The box's left column holds the buttons' own pictures, never a button's name in
  words ("Cross", "D-pad"): the press as its picture (two for a second press, any of two buttons
  with a slash), then "+" and what is held. The cell's words are for a screen reader (its
  `aria-label`, naming the buttons) and for nothing else.
- **PADREF-57** A small caption in italics says how: "single tap" for a plain press, "hold",
  "double tap", then the row's other words ("in the air"). A press with a held button or a motion has
  no tap word, only its other words. No game's name is in these words.
- **PADREF-58** A held D-pad is always the arrow of its `withDirection` (the arrows spells use),
  never the word "D-pad"; with no direction, the whole D-pad's picture. A motion is arrows ahead of
  the press: (down)(up)(X).
- **PADREF-59** A pad's second-row shoulder buttons are drawn behind the first row's: L2 and R2
  before L1 and R1, every one opaque (a faint button is dimmer in colour, not see-through), and the
  back one's bottom edge unstroked, so only its sides and top show above the front one. Checked on
  the built page on every skin (`tools/ui-check-pad-phone.mjs`).

- **PADREF-60** Several labels may open one box (the N64's C buttons: "Top C", "Left and right C"
  all open the group). A tap on a label closes the box only when that same label (or pad area) was
  the last tapped; a tap on another label of the open group keeps it open and moves on. The demo
  check taps every label in turn and expects a box after each.

## Moves, wrapped and spoken; lines and pictures (#540)

- **PADREF-61** The caption says only what is true: "single tap" only for a plain press of a button
  that is tapped (not a D-pad or stick: leaned on), never beside "tapped fast" (its own word) or a
  held button or a motion; a double-tapped, held press says "double tap, hold".
- **PADREF-62** The cell's spoken name has all the picture says: the motion, the press and "twice",
  what is held and its direction, the caption: "Down, up, then Cross", "Cross plus D-pad down, in
  the air", "Cross twice, in the air".
- **PADREF-63** A motion of the longest a pack may write (8 steps) wraps inside the left column and
  never runs under the move's name, nor does a "+" end a line with its arrow on the next. Checked
  on the built page at a phone's width.
- **PADREF-64** Each line has a halo of the paper's colour under it on a pale page, so a dark line
  shows where it crosses the dark pad: 3:1 against the pad on its own or through its halo.
- **PADREF-65** The letter on a small button picture (L1, R1) sits inside its outline: a picture's
  letter grows at most one and a half times to reach a legible size. A diagonal arrow has a shaft, so
  its corner is plain. The words beside the pad sit on a panel their own size, not their box's.
- **PADREF-68** A row with a motion made while a button is held draws the held press first, then
  the arrows, and says "hold, then let go"; a long motion has the box's width above the move's words,
  so no icon sits alone on a line. A motion ended by the press (down, up, then Cross) is unchanged.
  _(the lead, #540, Wing Smash)_
- **PADREF-69** The "+" stays with the press before it, so a wrapped line never starts with it.
- **PADREF-70** A use whose second line only repeats its picture ("Jump" over "Cross") leaves the line out.
- **PADREF-71** Up, down, left and right are drawn as the same tailed arrow as the other six. A
  direction is a direction: they are named "Up", "Down", "Left" and "Right" (the C buttons are
  PADREF-97).
- **PADREF-72** Tapping a button does not switch the other labels off: they keep their ink, their
  bold use and the pill on "+N more"; the tapped one is told apart by its frame.
- **PADREF-73** The tapped label's frame is round its words, not round the whole box its words sit
  in (which was twice their width on an iPad).
- **PADREF-74** A box that opens past the end of the screen is scrolled into view, as an item's
  details are (ITEMS-05), also when the tap is on another label of the box that is already open; a
  box taller than the screen is left with its top where it is. No smooth scroll for a player who
  asks for reduced motion. _(the lead, #540: iPad on its side)_
- **PADREF-80** Buttons a use needs held together (`with`) are drawn with "+" between them, after
  the press, and said "and"; "/" is only between a row's `buttons`, any one of which does it. A held
  D-pad drawn as the arrow of its `withDirection` has its "+" as well as every other held button
  (`Cross + arrow + R1`). _(the
  lead's review of #605: "Back to the title screen" drew `Start + L2 / R2 / L1 / R1 / Select`; ticket #639)_
- **PADREF-81** Moving a stick has no "single tap" under it on the PlayStation and Xbox pads
  either, where the sticks are L3 and R3; a click of the stick (`pressed in`) is a tap and keeps
  it. _(the lead's review of #605: Legend of Mana, Vagrant Story)_
- **PADREF-82** A row whose `buttons` hold the D-pad and that names a `withDirection` (a move that
  presses the D-pad by itself, 0.39.0, PADREF-66 and 67) draws that direction as its arrow in
  place of the plain D-pad and is said "D-pad down"; the line under the use is kept then, since the
  arrow is not what it repeats. A D-pad with no direction is as it was. _(the lead's review of #605: Duck)_
- **PADREF-83** The demo's pad check lists the games whose packs name a pad (both games of the
  pinned Ship of Harkinian pack), and a full `yarn ui:demo` fails when one of them drew no pad,
  naming it: the check cannot pass with no pad drawn at all. A run over some games is excused, and the
  message says what was seen. _(the lead's review of #605)_
- **PADREF-86** A D-pad pressed in a direction is said with it also when a button is held with it
  ("D-pad down plus R1"), as it is drawn: the arrow is the direction. _(the lead's review of #605,
  ticket #639)_
- **PADREF-87** A demo run over some games says which of the pad-bearing games drew and measured a
  pad and which it did not, so an excused run is not silent about a pad never measured. _(the lead's
  review of #605, ticket #639)_
- **PADREF-75** A pad's second shoulder buttons (the PS pad's L2 and R2, the Xbox pad's LT and RT)
  run their sides down until they end under the first shoulder button's fill (L1 and R1, LB and
  RB), which is drawn over them, so the picture shows the second button's side curves and top and
  no loose corner or gap where the two meet. On every pad but the N64's the first shoulder buttons end inside the
  body, so no corner of one shows beside it, and each shoulder's
  line starts on the shoulder. The second button's sides stay inside the first's
  width, nothing of it passes the first's lower edge or the drawing's box, and the first is drawn
  after it.
- **PADREF-76** On a pad with both, Start and Select sit in the middle of the controller's centre
  band (the body between the two sides), found from the body's own shape, not a fixed offset: the
  offline check measures each one's centre against the body's fill at its x, within a pixel, on a
  phone and an iPad. The tap areas stay 56 units across and clear of each other and of the sticks'. _(the maintainer, 2026-12-26)_
  **On the PlayStation pad they are level with Square instead,** and closer to each other than one
  of them is wide; the check measures them against Square's centre. _(the maintainer, later that day,
  on the PC)_
  **On the Super Nintendo pad they sit where the real one has them,** level with each other and below
  the middle, between Y's height and B's; the browser check leaves that pad out and a unit test holds
  the places. _(the maintainer, 2026-12-31, on the sheet of the traced pads: "those controller
  pictures, night and day differences. Looks good, well done.")_
- **PADREF-77** The D-pad's cross has a touch of corner radius on its eight outer corners, an eighth
  of the arm's width, the four joins where the arms meet kept sharp. _(the maintainer, 2026-12-26)_
- **PADREF-78** On the PlayStation pad, L2 and R2 are centred horizontally on L1 and R1 (the same
  centre x), and each of the four's letters is on that centre too, nothing else about them changed: an experiment the maintainer asked for. _(the maintainer, 2026-12-26)_
- **PADREF-79** The offline check's set about a console is titled with that console's name, derived
  from the pad it draws ("On the PlayStation", "On the N64"), never another's.
- **PADREF-84** A label's line ends at its words: the last point is no more than a pixel or two
  from the words' panel on the side it runs to, so on an iPad no line stops short of its box and
  each box reads as the end of its own button's line. The label's own box has no inset (the words
  sit on its edge). The offline check measures the gap on every tap, on a phone and an iPad.
  _(the lead's pictures of #641, ticket #639, 2026-12-26)_
- **PADREF-85** Each "+" is one unit with the picture after it, and the press with what is held
  with it is one group that never wraps, so on a phone no line ends with a "+" and its picture
  starts the next (nor does one start with it; this amends PADREF-69). The offline check names a
  line that ends or starts with "+". _(the lead's pictures of #641, ticket #639, 2026-12-26: "Throw your sub-weapon")_
- **PADREF-88** A label's line leaves the controller's outline whole where it crosses it: the halo
  (PADREF-64) is drawn only over the body, and the body's edge again over the halo. _(the maintainer,
  2026-12-26: "missing the stroke in the center part around the controller")_
- **PADREF-89** In a small button picture (the moves list), a shoulder button's letter (L1, L2, R1,
  R2) is in the middle of its shape, across and down: on the whole pad it sits higher, where the
  button in front leaves room. _(the maintainer, 2026-12-26)_
- **PADREF-90** A button's name isn't written where its picture or its line already says which it is:
  not on the labels beside the pad, nor in the phone's list, which reads picture, then use ("(X)
  Jump", not "(X) Cross Jump"). The use is bold in its place. The list keeps the name where the
  picture can't say (a plain round button, a stick on a pad with two), a label two buttons share
  shows both pictures, and a screen reader is still told the name. _(the maintainer, 2026-12-26:
  "keep the icon, but drop the text")_
- **PADREF-91** When the only entry with a pad of its own is held back by the level, the moves the section's other entries share are still drawn, on the section's pad, as a set of their own: a withheld entry takes its own set with it and nothing else. _(ticket #753, from #605's first review)_
- **PADREF-92** A box taller than the screen whose top is off the screen (above it, or past its foot) is scrolled so its heading is at the top; one already showing its top is left where it is (this amends PADREF-74). Tested with a mocked layout, which proves the call and its alignment, not where a real browser lands the box. _(ticket #753)_
- **PADREF-93** A box whose uses go away (the level withholds them) is closed for good: when its rows come back it stays shut until the player taps again. _(ticket #753)_
- **PADREF-94** The polite live region that tells a screen reader a box opened is on the page before the box is, and stays: it is never the box itself, which arrives with its content and so is not announced. Each label and phone row says whether its box is open (`aria-expanded`) as well as pressed. _(ticket #753)_
- **PADREF-95** A row with a motion made while a button is held, and another button held with the press, draws the press and what is held with it first (together, as one group), then the arrows, as it says it: "Cross plus L1, hold, then down, up" (this completes PADREF-68). _(ticket #753)_
- **PADREF-97** A step of a `sequence` may be `c-up`, `c-down`, `c-left` or `c-right` (the N64 C buttons):
  drawn as the same tailed arrow as up, down, left and right, and named "C-Up", "C-Down", "C-Left" and
  "C-Right" (the name a screen reader gets and the hover title), wherever a sequence is drawn: a moves
  page, a Reference song entry, a pad row. A pad row's `sequence` accepts the four words; they are no
  D-pad direction, so `withDirection` still refuses them. In a Reference entry's or a moves page's
  `sequence` an older core prints the words as text; in a pad row's `sequence` it refuses the pack
  (the schemas are strict). Either way a plugin using them sets `minSdk` to the version that holds
  them. _(the lead's review of #817: both Zeldas' ocarina
  songs showed "Up" for the C buttons)_
- **PADREF-98** Every outline of a controller is drawn in one ink, the body's, whether or not the game
  uses the button: an unused one is told by its faint letter or symbol, and by having no line and no
  label. A part that is no button (the Dreamcast's memory card window) is thinner, at 3:1 or more on
  the body. Checked on all five pads, on every page colour and a manual's paper. _(the maintainer,
  2026-12-28: "the controller has undrawn outline on playstation controller": Castlevania uses no L2
  and neither stick, and their outlines were paler than the rest)_
- **PADREF-99** A straight edge of a controller is written as a line, never as a curve whose handles lie on it.
  Why: the maintainer's iPad (iPadOS 16.7) showed the PlayStation and Xbox controllers without the
  outline of their middle, where these two had flat curves and the N64's had none; no engine here
  leaves it out (2026-12-28).

## A button that waits for an item

- **PADREF-100** A row with `needs` whose `revealWhen` isn't met, and would be with those items held,
  waits for them alone. At the level "everything" it is drawn whole, on its button and in the box,
  and each of its needs is named, one known not to be held with the words "not found yet" on its
  chip. An item that isn't read isn't called missing. Any use with `needs` says so on its chips.
  _(the maintainer, 2026-12-31: "ref->controls has question marks over controls even with spoilers
  set to everything")_
- **PADREF-101** Below "everything" such a row is held back, and a button it is pressed with that has
  no other use shown says "?" once, however many rows wait on it; two buttons that share a line (the
  N64's left and right C) are one here. Its box says "L1 takes something you
  haven't found yet." The page holds no id, name or label of the row or of what it needs, even one
  the player revealed elsewhere. A button that already does something gets no "?" and no count. With
  the inventory not read nothing is said, for "not found yet" isn't known.
- **PADREF-102** A reveal that holds more than the needs (a story flag, a spell not cast yet, a hero
  who isn't the one played) holds the row back at every level until that part is met, with no "?" to
  tell of it. A pack whose buttons no item wakes for one hero says so in the row's `revealWhen`.
- **PADREF-103** A row with `needs` whose reveal is met only while they are missing is a pack's own "?"
  (Castlevania's, before PADREF-101): it is never drawn, since the page's own takes its place.
