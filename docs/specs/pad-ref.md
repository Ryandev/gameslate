# Ref: the game's controller (#537)

Ref's How to Play opens on a drawing of the game's own pad, a line from each button to what it
does, as an old manual drew it (the maintainer, 2026-12-25: "old game manuals would have a picture
of the controller and lines coming off telling you what each button was for"; on the mockup: "it
would be nice to be able to tap on each button for all the details … shoulder button labels are
drawn above, not to the side, 'd-pad' not directional pad, and the n64 controller is 'a little
off' for the shape of it"). Criteria 01 to 11 are the ticket's, in its order. The sdk holds the
data and the joins (PADREF-12 to 22); the drawing is the web's (the italic ones).

- _PADREF-01 (not built: the drawing) A row with buttons is joined to them on the pad; a button
  with no row has no line and is faint. (The join is PADREF-12, the faint button PADREF-14.)_
- _PADREF-02 (not built: the drawing) Every button that does something can be tapped, on the pad
  and on its label or row, and shows all its uses in one box right under the pad, on an iPad and a
  phone alike; the tapped button lights up. (Which buttons can be tapped is PADREF-14.)_
- _PADREF-03 (not built: the drawing) Shoulder buttons are labelled above the pad, not at the
  side. The label is "D-pad". (The sdk's pads say both: PADREF-16.)_
- _PADREF-04 (not built: the drawing) No line crosses another line or another button, and no text
  lies over the drawing, checked offline on the drawn page._
- _PADREF-05 (not built: the drawing) The picture's text is at least 14 px, tap areas at least
  44 px._
- _PADREF-06 (not built: the drawing) A button with several uses shows its plain use and a count.
  (The count and the plain use are PADREF-13.)_
- **PADREF-07** Uses follow the spoiler level and `revealWhen` as their entries do: a move not
  learnt is neither shown nor counted, whichever level.
- _PADREF-08 (not built: the drawing) An entry with several sets of moves (Sonic Unleashed by day
  and by night) gets a switch above the pad. Which entries are one set is PADREF-25: entries under
  a section's `pad` merge onto one pad; an entry naming its own `pad` is a set of its own, plus the
  shared ones, and two such sets are switched between, never merged._
- _PADREF-09 (not built: the drawing) A button underneath (the N64's Z) is dashed and says
  "underneath"; second-row shoulder buttons show behind the first. (The pads say which: PADREF-16.)_
- _PADREF-10 (not built: the drawing) A screen reader gets the same list of buttons and uses, and
  the keyboard reaches each button._
- _PADREF-11 (not built: the drawing) The drawings are ours: nothing traced, no logo, no maker's
  name or colours. The four PlayStation shapes only label buttons, never decorate._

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
  are faint. The N64's four C buttons share one tap area, which opens all four.
- **PADREF-15** The pads are core data: five of them (`n64`, `ps`, `xbox`, `gamecube`,
  `dreamcast`), each with its buttons' ids, its drawing, a route for each line and the side of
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
- **PADREF-33** A row takes `needs` (1 to 6 item ids): what a move takes, **all** of them (swimming
  takes three relics); a move with another way is another row. The pack check refuses an item the
  catalogue lacks, as an entry's `needs`. A row with `needs` is no button's plain use (PADREF-38).
- **PADREF-34** A row takes `revealWhen`, a condition, as an entry does: until it holds the row is
  withheld, neither shown nor counted nor on its button (PADREF-07), whichever the spoiler level. The text list of an entry's rows holds it back too (the web drops
  a row whose `revealWhen` is unmet or unknown).
  The pack check reads it like any condition. `padUses` takes a view of each row for it.
- **PADREF-35** A row takes `also`: 1 to 4 plain needs that are not collected things ("a shield in
  that hand", "MP", "deep water"), each 1 to 40 characters. They are always shown and never a
  spoiler. A row with `also` is no button's plain use (PADREF-38).
- **PADREF-36** A row's `when` takes one word more: "pressed again" (a second jump, changing
  back).
- **PADREF-37** A row takes `sequence`: 1 to 8 steps of the motion before the press in `buttons`,
  drawn as an entry's `sequence` is. A row's step is one of `a`, `up`, `down`, `left`, `right`,
  `forward`, `back`, `up-forward`, `down-forward`, `up-back`, `down-back` (the last six relative to
  the way the player faces; case ignored), the one vocabulary the web draws as arrows, handed to it lowercased (`Down-Forward` comes out
  `down-forward`); another
  word is refused for a row. An entry's `sequence` is left as it was (any word: a pack may name
  a note the web prints as text). The pack check refuses a row with `sequence` and no `buttons`.
- **PADREF-38** A row with `needs` or `also` is never a button's plain use (PADREF-13); when every row of a button has one, the plain use is
  the button's first row, as PADREF-13 says for rows that all have a `when`.
- _PADREF-39 (not built: the drawing) A row's `needs` are named as far as the spoiler setting
  allows, as anywhere else: a needed item not found is "?" when hidden. The page never prints the
  item's id, or any stand-in for its name, where it may not show the name: the text of a hidden
  need is exactly "?" and contains neither the id nor the item's label. `also` is shown at every
  level._
- _PADREF-40 (not built: the drawing) A use shows its `sequence` as arrows before its button, and
  its `needs` and `also` on its line in the box under the pad._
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
- **PADREF-75** A pad's second shoulder buttons (the PS pad's L2 and R2, the Xbox pad's LT and RT)
  run their sides down until they end under the first shoulder button's fill (L1 and R1, LB and
  RB), which is drawn over them, so the picture shows the second button's side curves and top and
  no loose corner or gap where the two meet. The second button's sides stay inside the first's
  width, nothing of it passes the first's lower edge or the drawing's box, and the first is drawn
  after it.
