import fs from 'node:fs';
import path from 'node:path';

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

/*
 * The co-op partners a game's demo state streams at time `t` (COOP-05): Doom's is a Player 2
 * walking a small loop beside the player's, made up as the player's loop is. `tools/demo-session.mjs`
 * sends them; `tools/ui-check-partners.mjs` expects as many on the Map, and none for the others.
 */
export function demoPartners(gameId, t) {
    if (gameId !== 'doom') return [];
    const position = {
        x: -160 + Math.cos(-t) * 40,
        y: 0,
        z: 256 + Math.sin(-t) * 20,
        headingDeg: (((-t * 57.3 - 90) % 360) + 360) % 360,
    };
    return [{ player: 2, locationId: 'freedoom1.e1m1', position }];
}

/*
 * Stand-in maps the demo says an older version of their plugin built (SETTINGS-45, MAP-17), by
 * the version it names; the others say the installed plugin's asset code built them.
 */
export const DEMO_OLDER_MAPS = {
    '2ship2harkinian': '0.0.1',
};

/*
 * Guides the demo PC has saved (GUIDES-10), for a game no demo plays: the daemon serves every
 * page a `frame-src` with their origins (GUIDES-06), as it would on a player's PC, while the
 * demo's own games show no guide tabs, so the approved screenshots stay as they are.
 * `tools/ui-check-guides.mjs` lends them to the game in front and frames the first, whose page it
 * answers offline, to prove the browser really loads a framed guide under that policy.
 */
export const DEMO_GUIDE_GAME = 'demo-guides-only';
export const DEMO_FRAMED_GUIDE = {
    id: 'gframed',
    name: 'Framed guide',
    url: 'https://framed.example.org/guide',
    frame: 'allowed',
    icon: false,
};
export const DEMO_REFUSED_GUIDE = {
    id: 'grefused',
    name: 'Refusing guide',
    url: 'https://refused.example.org/guide',
    frame: 'refused',
    icon: false,
};

/* The flags idtech1 streams for the map it is on: each flag an objective of the map reads, unset
 * at the start of the demo. Left out, the map's objectives read unknown (MISSIONS-25), as they do
 * on any map whose flags aren't streamed, and the Missions page would offer none of them. */
export function doomMapFlags(root, locationId) {
    const manifest = JSON.parse(
        fs.readFileSync(path.join(root, 'tools/fixtures/doom-freedoom/manifest.json'), 'utf8'),
    );
    const flags = {};
    for (const obj of manifest.locations[locationId]?.objectives ?? [])
        for (const flag of obj.completedByFlags ?? []) flags[flag] = false;
    return flags;
}
