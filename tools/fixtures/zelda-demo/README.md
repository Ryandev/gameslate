# Zelda demo maps (hand-made)

Ocarina of Time's and Majora's Mask's maps are built on the player's PC from their own `.o2r`
archives (the shipofharkinian plugin's asset code), so a fresh install has none. These stand in
for a player's built maps in `yarn demo` and `yarn ui:demo`: one made-up square hall with side
rooms for the demo's location (Water Temple, Woodfall Temple) and a few made-up pins, drawn by
hand in the coordinates and room the demo walks in. Nothing here comes from the games
(`.claude/rules/data-licensing.md`).

Woodfall Temple lists seven made-up floors, each named "Woodfall Temple - <part>" and drawing the
same hall, so `yarn ui:demo` sees a place with more floors than a phone's bar has room for:
buttons on an iPad held sideways, a dropdown on a phone, and no button repeating the place's name
(`tools/ui-check-floors.mjs`, MAP-15 and MAP-16). The demo walks on the first.

The Water Temple's layer names three made-up places as text over the hall ("Great Hall" in the
demo's own location, "Cellar" in an area the demo never visits, "West Room" with no area), so
`yarn ui:demo` sees place names drawn over a map (`tools/ui-check-place-names.mjs`, MAP-31).
Its east room is a cell explored only away from the Water Temple, so never in the demo: the
spoiler check sees it left out at level 1, in the grey fog at level 2 and drawn at level 3
(`tools/ui-check-fog.mjs`, MAP-19).
