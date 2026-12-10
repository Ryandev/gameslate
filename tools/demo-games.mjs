/*
 * The demo's games that come with a map: their local assets (a Freedoom extraction for Doom,
 * hand-made stand-ins for the Zelda ports' built maps), installed by `tools/demo-session.mjs`.
 * `tools/ui-check-demo.mjs` runs its map checks on these only: a game without a guide or a map
 * (super-mario-64 in the demo) has no pins to check.
 */
export const DEMO_LOCAL_ASSETS = {
    doom: 'tools/fixtures/doom-freedoom',
    'ship-of-harkinian': 'tools/fixtures/zelda-demo/ship-of-harkinian',
    '2ship2harkinian': 'tools/fixtures/zelda-demo/2ship2harkinian',
};
