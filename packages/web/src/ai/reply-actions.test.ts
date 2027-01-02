import { guardNotNull, type GameManifest, type GameState, type MapLandmark } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { resolveTrailFromReplyOrQuery, type ReplyResult } from './reply-actions.js';
import { cellMap, oneLayerMap, packData, pin, pos, state } from '../testing/fixtures.js';
import { categoryShownForCase, PIN_CATEGORY_CASES } from '../testing/pinCategoryCases.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { scopeAt } from '../testing/spoilers.js';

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
const showAll = () => true;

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
            categoryShown: showAll,
            spoilers: EVERYTHING_SCOPE,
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

    it('MAP-63: a reply naming an opened door of a still-a-place category gets its waypoint', () => {
        const door = pin('blue_door', {
            label: 'Blue Door',
            kind: 'poi',
            category: 'doors',
            collectedBy: { flag: 'opened' },
        });
        const reply = (flags: Record<string, boolean>, categories = true) =>
            resolveTrailFromReplyOrQuery({
                replyText: 'The Blue Door needs the Blue Keycard.',
                userQuery: 'Which door needs the Blue Keycard?',
                manifest: manifest([...palacePins, door]),
                state: state({ position: pos(0, 0, 220), flags }),
                maxTier: 2,
                pack: packData({
                    pinCategories: [
                        {
                            id: 'doors',
                            label: 'Doors',
                            shownByDefault: true,
                            stillAPlace: categories,
                        },
                    ],
                }),
                categoryShown: showAll,
                spoilers: EVERYTHING_SCOPE,
            });
        expect(waypointTargets(reply({ opened: true }))).toContain('Blue Door');
        /* a category that isn't a place: an opened pin is done, with no button, as before */
        expect(waypointTargets(reply({ opened: true }, false))).not.toContain('Blue Door');
    });

    it("ITEMS-25: offers how to obtain a named item only when the inventory says it isn't held", () => {
        const { inventory: _read, ...unread } = atPalace;
        const obtainOffers = (s: typeof atPalace) =>
            resolveTrailFromReplyOrQuery({
                replyText: 'A Red Potion would help here.',
                userQuery: 'Any tips?',
                manifest: manifest(palacePins),
                state: s,
                maxTier: 3,
                categoryShown: showAll,
                spoilers: EVERYTHING_SCOPE,
            }).actions.filter(a => a.kind === 'followup' && a.label === 'More info on Red Potion');
        expect(obtainOffers(atPalace)).toHaveLength(1);
        expect(obtainOffers({ ...atPalace, inventory: ['red_potion'] })).toHaveLength(0);
        expect(obtainOffers(unread)).toHaveLength(0);
        /* an item the pack doesn't read may be held */
        expect(obtainOffers({ ...atPalace, inventoryUnread: ['red_potion'] })).toHaveLength(0);
    });

    it('offers this map’s exits when a nudge sends the player to another area, never a guard', () => {
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Leave the palace and head toward the Northern Woods.',
            userQuery: 'Give me a directional nudge',
            manifest: manifest(palacePins),
            state: atPalace,
            maxTier: 1,
            categoryShown: showAll,
            spoilers: EVERYTHING_SCOPE,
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
            categoryShown: showAll,
            spoilers: EVERYTHING_SCOPE,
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
            categoryShown: showAll,
            spoilers: EVERYTHING_SCOPE,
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

describe('reply waypoints skip pins from a category the player does not show', () => {
    const cache = (c: (typeof PIN_CATEGORY_CASES)[number]) =>
        pin('cache', {
            label: 'Supply Cache',
            kind: 'objective',
            world: [200, 0, -200],
            ...c.category,
        });

    it.each(PIN_CATEGORY_CASES)('Map Nudge, $name: offered $offered', c => {
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Look around this room.',
            userQuery: 'Give me a directional nudge',
            manifest: manifest([...palacePins, cache(c)]),
            state: atPalace,
            maxTier: 1,
            multiWayfind: true,
            categoryShown: categoryShownForCase(c),
            spoilers: EVERYTHING_SCOPE,
        });
        expect(waypointTargets(r).includes('Supply Cache')).toBe(c.offered);
    });

    it.each(PIN_CATEGORY_CASES)('chat reply naming it, $name: offered $offered', c => {
        const r = resolveTrailFromReplyOrQuery({
            replyText:
                'The Supply Cache is ahead.\n[[WAYPOINT:cache|Set waypoint to Supply Cache]]',
            userQuery: 'Where is the Supply Cache?',
            manifest: manifest([...palacePins, cache(c)]),
            state: atPalace,
            maxTier: 2,
            categoryShown: categoryShownForCase(c),
            spoilers: EVERYTHING_SCOPE,
        });
        /* a route's stops are ids (SPOILERS-62), a button's target is the pin's name */
        const routedIds = (r.trail?.waypoints ?? []).map(w => w.landmarkId);
        expect(waypointTargets(r).includes('Supply Cache')).toBe(c.offered);
        expect(routedIds.includes('cache')).toBe(c.offered);
    });

    it('still routes to a hidden-category pin the player tapped', () => {
        const hidden = PIN_CATEGORY_CASES[0];
        guardNotNull(hidden, 'there are no pin category cases');
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'It is ahead. [[TRAIL:cache|Route to Supply Cache]]',
            userQuery: 'How do I reach this?',
            manifest: manifest([...palacePins, cache(hidden)]),
            state: atPalace,
            maxTier: 2,
            focusedLandmark: cache(hidden),
            categoryShown: categoryShownForCase(hidden),
            spoilers: EVERYTHING_SCOPE,
        });
        expect(r.trail?.waypoints.map(w => w.landmarkId)).toContain('cache');
    });
});

describe('reply waypoints read a kind-less pin as the map draws it', () => {
    /* Regression: a kind-less pin was a poi here, so it ranked and filtered unlike its map kind */
    it('ranks a kind-less pin waiting on an objective as an objective in Map Nudge', () => {
        const pois = ['Well', 'Statue', 'Bench', 'Shrine'].map((label, i) =>
            pin(`poi${i}`, { label, kind: 'poi', world: [-300, 0, 100 * i] }),
        );
        const throne = pin('throne', {
            label: 'Throne',
            requiresObjective: 'sit',
            world: [300, 0, 0],
        });
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Look around this room.',
            userQuery: 'Give me a directional nudge',
            manifest: manifest([...palacePins, ...pois, throne]),
            state: atPalace,
            maxTier: 1,
            multiWayfind: true,
            categoryShown: showAll,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(waypointTargets(r)[0]).toBe('Throne');
    });

    it('offers a kind-less spoiler-free pin as an entrance when the target is in another area', () => {
        const gate = pin('gate', { label: 'Palace Gate', spoilerFree: true, world: [0, 0, 400] });
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Leave the palace and head to the Northern Woods.',
            userQuery: 'Route me to the Northern Woods.',
            manifest: manifest([...palacePins, gate]),
            state: atPalace,
            maxTier: 2,
            offMapTarget: true,
            categoryShown: showAll,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(waypointTargets(r)).toContain('Palace Gate');
    });
});

/* regression: a model's guess at a kept-back pin or item became a button naming it */
describe('SPOILERS-25: reply buttons name nothing the spoiler level keeps back', () => {
    const shrine = pin('shrine', {
        label: 'Hidden Shrine',
        kind: 'poi',
        world: [-200, 0, 0],
        revealWhen: { flag: 'shrine_seen' },
    });
    const here = { ...atPalace, flags: { shrine_seen: false } };
    const reply = [
        'Try the Hidden Shrine, and bring a Red Potion.',
        '[[WAYPOINT:shrine|Set waypoint to Hidden Shrine]]',
        '[[ASK:Hidden Shrine?|What is in the Hidden Shrine?]]',
    ].join('\n');
    const replyAt = (level: 'left' | 'all', reveals: string[] = [], replyText = reply) =>
        resolveTrailFromReplyOrQuery({
            replyText,
            userQuery: 'Where next?',
            manifest: manifest([...palacePins, shrine]),
            state: here,
            maxTier: 3,
            categoryShown: showAll,
            spoilers: scopeAt(level, { state: here, reveals }),
        });
    const named = (r: ReplyResult) =>
        r.actions.map(a => (a.kind === 'waypoint' ? a.targetName : a.label));

    it('marks no route to a pin the map keeps back, though the reply asks for one', () => {
        const asked = 'Follow the line. [[TRAIL:shrine|The way there]]';
        expect(replyAt('all', [], asked).trail?.waypoints.at(-1)?.landmarkId).toBe('shrine');
        expect(replyAt('left', [], asked).trail).toBeNull();
    });

    it('offers no waypoint to, nor question about, a pin the map keeps back', () => {
        const r = replyAt('left');
        expect(named(r).join('\n')).not.toContain('Hidden Shrine');
        expect(r.trail).toBeNull();
        expect(named(replyAt('all'))).toEqual(
            expect.arrayContaining(['Hidden Shrine', 'Hidden Shrine?']),
        );
        /* once revealed, it may be named */
        expect(named(replyAt('left', ['pin:temple/shrine']))).toContain('Hidden Shrine');
    });

    it('MAP-99: offers no button naming a pin in a cell the level leaves out', () => {
        const vault = pin('vault', {
            label: 'Hidden Vault',
            kind: 'poi',
            world: [-200, 0, 0],
            cell: 'b',
        });
        const m = manifest(palacePins);
        const withCell: GameManifest = {
            ...m,
            locations: {
                ...m.locations,
                temple: { name: 'Palace', map: cellMap([...palacePins, vault], ['b']) },
            },
        };
        const at = (flags: Record<string, boolean>) => {
            const st = { ...atPalace, flags };
            return resolveTrailFromReplyOrQuery({
                replyText: reply
                    .replaceAll('shrine', 'vault')
                    .replaceAll('Hidden Shrine', 'Hidden Vault'),
                userQuery: 'Where next?',
                manifest: withCell,
                state: st,
                maxTier: 3,
                categoryShown: showAll,
                spoilers: scopeAt('found', { state: st }),
            });
        };
        /* the waypoint button and the follow-up that names it, both */
        expect(named(at({ b: false })).join('\n')).not.toContain('Hidden Vault');
        expect(named(at({ b: true }))).toEqual(
            expect.arrayContaining(['Hidden Vault', 'Hidden Vault?']),
        );
    });

    it('MAP-152: offers no button naming a live NPC in a cell the level leaves out', () => {
        const m = manifest(palacePins);
        const withCell: GameManifest = {
            ...m,
            locations: {
                ...m.locations,
                temple: { name: 'Palace', map: cellMap(palacePins, ['b']) },
            },
        };
        const at = (flags: Record<string, boolean>) => {
            const st: GameState = {
                ...atPalace,
                flags,
                npcs: [{ id: 'n1', label: 'Hollis', x: -200, y: 0, z: 0, cell: 'b' }],
            };
            return resolveTrailFromReplyOrQuery({
                replyText: 'Talk to Hollis.',
                userQuery: 'Who is here?',
                manifest: withCell,
                state: st,
                maxTier: 3,
                categoryShown: showAll,
                spoilers: scopeAt('found', { state: st }),
            });
        };
        expect(named(at({ b: false })).join('\n')).not.toContain('Hollis');
        expect(named(at({ b: true })).join('\n')).toContain('Hollis');
    });

    it('offers no "More info" on an item the level keeps back', () => {
        const pack = packData({ items: [{ id: 'red_potion', label: 'Red Potion' }] });
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Bring a Red Potion.',
            userQuery: 'Any tips?',
            manifest: manifest(palacePins),
            state: atPalace,
            maxTier: 3,
            categoryShown: showAll,
            pack,
            spoilers: scopeAt('left', { catalogue: pack.catalogue, state: atPalace }),
        });
        expect(named(r).join('\n')).not.toContain('Red Potion');
    });
});

describe('ITEMS-105: a place with several pins of one id', () => {
    const gate = (x: number, over: Partial<MapLandmark> = {}) =>
        pin('gate', { label: 'Garden Gate', kind: 'poi', world: [x, 0, 300], ...over });
    const late = { revealWhen: { flag: 'seen' } };
    it.each<[string, MapLandmark[], number]>([
        ['both drawn: the first, as a step takes it', [gate(300), gate(900)], 300],
        ['the first kept back by the level: the next', [gate(300, late), gate(900)], 900],
        ['the second kept back: the first', [gate(300), gate(900, late)], 300],
    ])('ITEMS-105: %s', (_, gates, x) => {
        const now = state({ position: pos(0, 0, 220), flags: { seen: false } });
        const base = manifest([]);
        const map = {
            ...oneLayerMap([]),
            layers: gates.flatMap((lm, nth) => oneLayerMap([lm], `f${nth}`).layers),
        };
        const r = resolveTrailFromReplyOrQuery({
            replyText: 'Go on.\n[[WAYPOINT:gate|Set waypoint to Garden Gate]]',
            userQuery: 'Where now?',
            manifest: {
                ...base,
                locations: { ...base.locations, temple: { name: 'Palace', map } },
            },
            state: now,
            maxTier: 2,
            categoryShown: showAll,
            spoilers: scopeAt('found', { state: now }),
        });
        const worlds = r.actions.flatMap(a => (a.kind === 'waypoint' ? [a.world[0]] : []));
        expect(worlds).toEqual([x]);
    });
});
