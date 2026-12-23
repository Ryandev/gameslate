/* The demo's Doom frame (`yarn demo doom`), apart from demo-session.mjs to keep it under the line
 * cap. */
import { demoPartners, doomMapFlags } from './demo-games.mjs';

export function doomFrame(t, tick, root) {
    return {
        type: 'bridge:state',
        gameId: 'doom',
        stateSchemaVersion: 1,
        capabilities: ['location', 'map_2d', 'inventory', 'stats', 'chat_chips'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 7 },
            locationId: 'freedoom1.e1m1',
            /* idtech1 0.10.4 names things as the IWAD does: Freedoom's, with its own ids for
             * what it names apart (Missiles, the Handgun; DOOM-18), and from 0.10.11 its skill
             * too (Extreme Carnage, not Doom's Ultra-Violence) */
            variant: 'freedoom',
            difficulty: 'freedoom_uv',
            /* walking a loop around the start room (Doom map units; z is Doom's y) */
            position: {
                x: -300 + Math.cos(t) * 160,
                y: 0,
                z: 256 + Math.sin(t) * 60,
                headingDeg: (((t * 57.3 + 90) % 360) + 360) % 360,
            },
            partners: demoPartners('doom', t),
            counters: {
                health: 100,
                armor: 0,
                kills: 3,
                killsTotal: 24,
                items: 1,
                itemsTotal: 12,
                secrets: 0,
                secretsTotal: 4,
                secretsLeft: 4,
                levelSeconds: Math.floor(tick / 5),
                bullets: 42,
                bulletsMax: 200,
                shells: 0,
                shellsMax: 50,
                freedoom_rockets: 0,
                freedoom_rocketsMax: 50,
                freedoom_cells: 0,
                freedoom_cellsMax: 300,
            },
            flagSets: { secrets: Array(64).fill(0) },
            inventory: ['fist', 'freedoom_pistol'],
            equipped: 'freedoom_pistol',
            objectives: {},
            /* idtech1 0.9.0 marks the player's own play, as against an attract demo (DOOM-12) */
            flags: { attract_demo: false, ...doomMapFlags(root, 'freedoom1.e1m1') },
        },
    };
}
