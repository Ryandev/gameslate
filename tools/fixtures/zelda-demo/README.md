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
