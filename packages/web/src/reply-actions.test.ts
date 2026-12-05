import type { GameManifest, MapLandmark } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { resolveTrailFromReplyOrQuery, type ReplyResult } from './reply-actions.js';
import { oneLayerMap, pin, pos, state } from './testing/fixtures.js';

/* A made-up game: the player is in a palace with two exits, a fountain and a guard. */
function manifest(landmarks: MapLandmark[]): GameManifest {
    return {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: [],
        locations: {
            temple: { name: 'Palace', map: oneLayerMap(landmarks) },
            woods: { name: 'Northern Woods' },
            swamp: { name: 'Southern Swamp' },
        },
        items: { red_potion: { name: 'Red Potion', category: 'bottle' } },
    };
}
const palacePins = [
    pin('ex_swamp', { label: 'Exit to Southern Swamp', kind: 'exit', world: [0, 0, -400] }),
    pin('ex_garden', { label: 'Exit to Garden', kind: 'exit', world: [500, 0, 0] }),
    pin('fountain', { label: 'Fountain', kind: 'poi', world: [-300, 0, 100] }),
    pin('guard', { label: 'Guard', kind: 'npc', world: [20, 0, 260] }),
];
const atPalace = state({ position: pos(0, 0, 220) });

const waypointTargets = (r: ReplyResult) =>
    r.actions.flatMap(a => (a.kind === 'waypoint' ? [a.targetName] : []));

describe('resolveTrailFromReplyOrQuery', () => {
    it("turns a reply's [[WAYPOINT]] and [[ASK]] tags into buttons and hides them", () => {
        const witch = pin('act_r7_witch', { label: 'Witch', kind: 'npc', world: [300, 0, 300] });
        const reply = [
            'The witch here needs medicine from the potion shop.',
            '[[WAYPOINT:act_r7_witch|Set waypoint to Witch]]',
            '[[ASK:More info on Red Potion|Where is the potion shop?]]',
        ].join('\n');
        const r = resolveTrailFromReplyOrQuery({
            replyText: reply,
            userQuery: 'What do I do with the witch?',
            manifest: manifest([...palacePins, witch]),
            state: atPalace,
            maxTier: 2,
        });
        expect(r.cleanText).toBe('The witch here needs medicine from the potion shop.');
        expect(waypointTargets(r)).toContain('Witch');
        expect(r.actions).toContainEqual(
            expect.objectContaining({ kind: 'followup', prompt: 'Where is the potion shop?' }),
        );
        expect(r.actions.some(a => a.kind === 'followup' && a.label.includes('Red Potion'))).toBe(
            true,
        );
    });

    it('offers this map’s exits when a nudge sends the player to another area, never a guard', () => {
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Leave the palace and head toward the Northern Woods.',
            userQuery: 'Give me a directional nudge',
            manifest: manifest(palacePins),
            state: atPalace,
            maxTier: 1,
            multiWayfind: true,
        });
        const targets = waypointTargets(r);
        expect(targets.length).toBeGreaterThanOrEqual(3);
        expect(targets).toContain('Exit to Southern Swamp');
        expect(targets).not.toContain('Guard');
        expect(r.actions.some(a => a.kind === 'followup')).toBe(true);
    });

    it('routes to a live NPC the reply names', () => {
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Visit the Seed Seller in the eastern grotto to buy a seed.',
            userQuery: 'Give me a directional nudge',
            manifest: manifest(palacePins),
            state: {
                ...atPalace,
                npcs: [{ id: 'live_npc_seed', label: 'Seed Seller', x: 540, y: -40, z: 120 }],
            },
            maxTier: 1,
        });
        expect(waypointTargets(r)).toContain('Seed Seller');
    });

    it("doesn't route to a same-named pin here when the question is about another area", () => {
        const spider = pin('gs', { label: 'Golden Spider', kind: 'poi', world: [100, 0, 100] });
        const ctx = {
            replyText: 'Leave the palace, head to the Northern Woods and find the spider at night.',
            userQuery: 'Route me to the Golden Spider on the house in the Northern Woods.',
            manifest: manifest([...palacePins, spider]),
            state: atPalace,
            maxTier: 2 as const,
        };
        const everyTarget = (r: ReplyResult) => [
            ...(r.trail?.waypoints ?? []).map(w => w.label),
            ...waypointTargets(r),
        ];
        expect(everyTarget(resolveTrailFromReplyOrQuery(ctx))).toContain('Golden Spider');
        const offMap = resolveTrailFromReplyOrQuery({ ...ctx, offMapTarget: true });
        expect(everyTarget(offMap)).not.toContain('Golden Spider');
        expect(everyTarget(offMap)).toContain('Exit to Southern Swamp');
    });
});
