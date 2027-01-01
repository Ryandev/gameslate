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

Woodfall Temple's "Close Rooms" floor (`woodfall_temple-demo-closeup`, before the last) has seven made-up
rooms on `maps/woodfall_temple-rooms.svg`, each with two close pictures (256 and 512 pixels) named by its
`closeUp` (MAP-603), and a flat Render picture. These pictures are not committed: `tools/make-demo-closeups.mjs`
draws them (colours, a border, a digit and bars, no game art) into the demo's local assets when
`tools/demo-session.mjs` starts, at the sizes the manifest names. The room `hall_held` is held back
by the spoiler level and `hall_unbuilt`'s pictures are left out of `assets-manifest.json`, so
`tools/ui-check-map-closeup.mjs` (MAP-614 to MAP-620) sees that no request names either.

Woodfall Temple's last floor (`woodfall_temple-demo-7`) has a Render picture,
`maps/woodfall_temple-demo-7.png`, listed in `assets-manifest.json`: a 64 x 64 made-up pattern (a
checkerboard with a stripe) written by `tools/make-demo-render.mjs` from nothing, with no game art
(`.claude/rules/data-licensing.md`). It is there so `yarn ui:demo` has a floor drawn from a
picture, which the pinch check (`tools/ui-check-map-pinch.mjs`, MAP-564 to MAP-571) zooms to see the
stand-in under it; the other demo floors are drawings, whose Map has no picture to drop.
