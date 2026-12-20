# Co-op

Co-op partners on the map. The maintainer, 2026-12-17: "show the co-op partner on screen, if we
do so we need a legend (P1, P2 etc) and colour coded icons." And on 2026-12-20, watching a
Freedoom co-op reel on the demo page: "no coop player yet?" (#98). Doom's co-op games and attract
demos are the first to send them.

- **COOP-01** A game in a co-op session can tell GameSlate about each other player: their
  number (the local player is P1, the others P2 to P16, each number once), the place they are in
  and, when the game streams it, where in that place. A position with no place is refused. A
  partner walking about is a live frame; one joining, leaving or changing place is a discrete one.
  _(the maintainer, 2026-12-17)_
- **COOP-02** A partner is only ever named by their number, never by the name they chose: a
  name, team or room code is other people's text, so GameSlate drops anything about a partner
  beyond their number, place and position before it reaches a screen. _(the lead's brief,
  2026-12-17: "Labels are P1/P2, never the partner's chosen name")_
- **COOP-03** A partner's place and position change as they move without being saved as the
  last session: a session restored after the game closes shows no partners, who may have left
  long since. _(the lead, 2026-12-17)_
- **COOP-04** Partners never go into the AI chat's prompt: where another person is playing isn't
  the player's to send to an AI provider. _(the lead, 2026-12-17; `security-design.md`)_
- **COOP-05** The Map draws each partner in the place it shows as a mark of its own, apart from
  the player's red arrow: the player's arrow shape in the partner's own colour (Player 2 the first
  of the theme's four partner colours, each next player the next), edged in white so it reads on
  the floor, pointing where they face (a dot where the game doesn't say), with the label "Player
  2" beside it, which is the legend. Settings → How to read GameSlate shows the mark. A partner
  in another place, or with no position, isn't drawn; on a map with floors, only the partners at
  the shown floor's height are (all of them on a floor that gives no height). A mark opens
  nothing, so it takes no taps. _(the maintainer, 2026-12-17: "a legend (P1, P2 etc) and colour
  coded icons"; 2026-12-20, #98)_
- **COOP-06** Partners follow the title-phase rule (SHELL-28): in an attract demo's co-op reel
  they are drawn live, like the demo's own marine, and nothing about them is kept. A partner's
  place reveals nothing, in play or before it: only the player's own place is an area visited
  (SPOILERS-12, SPOILERS-30). _(#98, 2026-12-20)_
- **COOP-07** A partner's label takes part in the Map's label placement (MAP-31): it goes first,
  on the side of its mark that covers no other partner's label or mark, no pin, no group bubble
  and no place name, and is hidden only where no side is free. Partners standing together
  (co-op marines spawn on one spot) read as separate marks with their own labels. _(#142, from
  #98's UI review: on E2M4 "Player 3" sat over "Player 2" and the Start label)_
