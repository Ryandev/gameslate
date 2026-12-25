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
  and by night) gets a switch above the pad._
- _PADREF-09 (not built: the drawing) A button underneath (the N64's Z) is dashed and says
  "underneath"; second-row shoulder buttons show behind the first. (The pads say which: PADREF-16.)_
- _PADREF-10 (not built: the drawing) A screen reader gets the same list of buttons and uses, and
  the keyboard reaches each button._
- _PADREF-11 (not built: the drawing) The drawings are ours: nothing traced, no logo, no maker's
  name or colours. The four PlayStation shapes only label buttons, never decorate._

## The contract (an sdk minor)

- **PADREF-12** A Ref entry's rows take optional `buttons` (ids on the pad), `when` (one of a
  closed list of words) and `short` (a few words for the line), and an entry or a section takes
  `pad` (`n64`, `ps`, `xbox`, `gamecube` or `dreamcast`; the entry's wins over its section's).
  A row's uses are joined to its buttons: the list of uses has one use per row, and each button
  has the uses of the rows naming it.
  A plugin that uses `pad`, `buttons`, `when` or `short` sets `minSdk` to the sdk that ships
  this change (SETTINGS-65): the schemas are strict, so an older core refuses the whole pack.
- **PADREF-13** A button's uses give their count and its plain use: the first use with no `when`,
  or the first use when all have one.
- **PADREF-14** The buttons that can be tapped are those with at least one shown use; the rest
  are faint. The N64's four C buttons share one tap area, which opens all four.
- **PADREF-15** The pads are core data: five of them (`n64`, `ps`, `xbox`, `gamecube`,
  `dreamcast`), each with its buttons' ids, its drawing, a route for each line and the side of
  its label. No pad or button carries a game's id.
- **PADREF-16** Every pad's shoulder buttons are labelled on top, the D-pad is called "D-pad",
  and a button underneath or behind the others says so in its `layer`.
- **PADREF-17** The pack check refuses a row's button its pad doesn't have, a row with buttons
  where no pad is named, and a button named twice in one row.
- **PADREF-18** An entry with no `pad` draws as it does today: rows without `buttons` or `when`
  are no change, and no entry or section needs a pad.
- **PADREF-19** Every pad's lines are drawn clear of each other and of the buttons: each route
  starts at its button and ends on the edge of the drawing's box, and no two routes cross.
- **PADREF-20** Each tap area on a pad is at least 56 units across (44 px with the pad 316 px
  wide), and none lies over another.
- **PADREF-21** The words a row's `when` may be are a closed list: held, tapped twice, in the
  air, on the ground, with another button, with a direction, standing still, running, crouching,
  aiming, underwater, charged. A word outside it is refused.
- **PADREF-22** A row's `short` is a few words (40 characters at most); a longer one is refused.
