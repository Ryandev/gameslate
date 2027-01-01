import { describe, expect, it } from 'vitest';
import { STATE_LIMITS } from './state-limits.js';
import {
    ClientWsMessageSchema,
    GameStateSchema,
    MapTrailSchema,
    SpotlightTargetSchema,
} from '../types-schema.js';
import { PackViewsSchema } from '../views.js';

/* SETTINGS-51 (security audit 2026-12-12, M2): a plugin's state and views are bounded, so it can't copy game
 * memory into what every viewer and the AI prompt receive */

const state = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    objectives: {},
    flags: {},
};

const issue = (value: unknown) => {
    const parsed = GameStateSchema.safeParse(value);
    return parsed.success ? null : parsed.error.issues[0];
};

describe('GameStateSchema bounds', () => {
    it('SETTINGS-51: refuses a 1 MB locationId, naming the field and the limit', () => {
        const refused = issue({ ...state, locationId: 'x'.repeat(1024 * 1024) });
        expect(refused?.path).toEqual(['locationId']);
        expect(refused?.message).toMatch(new RegExp(`${STATE_LIMITS.idChars}`));
    });

    it('SETTINGS-51: refuses a flag set over its byte limit, and takes one at it', () => {
        const bytes = (n: number) => Array.from({ length: n }, () => 0xff);
        const refused = issue({
            ...state,
            flagSets: { leak: bytes(STATE_LIMITS.flagSetBytes + 1) },
        });
        expect(refused?.path).toEqual(['flagSets', 'leak']);
        expect(refused?.message).toMatch(new RegExp(`${STATE_LIMITS.flagSetBytes}`));
        expect(issue({ ...state, flagSets: { ok: bytes(STATE_LIMITS.flagSetBytes) } })).toBeNull();
    });

    it.each([
        [
            'an inventory',
            { inventory: Array.from({ length: STATE_LIMITS.listEntries + 1 }, () => 'i') },
        ],
        [
            'enemies',
            {
                enemies: Array.from({ length: STATE_LIMITS.listEntries + 1 }, (_, i) => ({
                    id: `e${i}`,
                    label: 'E',
                    x: 0,
                    y: 0,
                    z: 0,
                })),
            },
        ],
        ['a key', { flags: { ['k'.repeat(STATE_LIMITS.idChars + 1)]: true } }],
        [
            'an actor label',
            { npcs: [{ id: 'n', label: 'l'.repeat(STATE_LIMITS.idChars + 1), x: 0, y: 0, z: 0 }] },
        ],
        ['an item id', { inventory: ['i'.repeat(STATE_LIMITS.idChars + 1)] }],
    ])('refuses %s over its limit', (_what, over) => {
        expect(issue({ ...state, ...over })).not.toBeNull();
    });

    it('SETTINGS-51: bounds the unread items as it does the inventory', () => {
        const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
        expect(issue({ ...state, inventoryUnread: ids(STATE_LIMITS.listEntries) })).toBeNull();
        expect(
            issue({ ...state, inventoryUnread: ids(STATE_LIMITS.listEntries + 1) })?.path,
        ).toEqual(['inventoryUnread']);
        expect(
            issue({ ...state, inventoryUnread: ['i'.repeat(STATE_LIMITS.idChars + 1)] })?.path,
        ).toEqual(['inventoryUnread', 0]);
    });

    it('refuses a record with too many keys, naming the limit', () => {
        const flags = Object.fromEntries(
            Array.from({ length: STATE_LIMITS.recordKeys + 1 }, (_, i) => [`f${i}`, true]),
        );
        const refused = issue({ ...state, flags });
        expect(refused?.path).toEqual(['flags']);
        expect(refused?.message).toMatch(new RegExp(`${STATE_LIMITS.recordKeys}`));
    });
});

describe('PackViewsSchema bounds', () => {
    const views = { facts: [], statusStrip: null, timelines: [] };
    it('refuses a fact over the text limit and too many facts', () => {
        const long = PackViewsSchema.safeParse({
            ...views,
            facts: ['f'.repeat(STATE_LIMITS.textChars + 1)],
        });
        expect(long.success).toBe(false);
        const many = PackViewsSchema.safeParse({
            ...views,
            facts: Array.from({ length: STATE_LIMITS.facts + 1 }, () => 'f'),
        });
        expect(many.success).toBe(false);
    });

    it('refuses a status strip label over the text limit, and too many timelines', () => {
        const label = PackViewsSchema.safeParse({
            ...views,
            statusStrip: { label: 's'.repeat(STATE_LIMITS.textChars + 1) },
        });
        expect(label.success).toBe(false);
        expect(
            PackViewsSchema.safeParse({ ...views, statusStrip: { label: 'Day 1' } }).success,
        ).toBe(true);
        const timeline = { id: 't', title: 'T', entries: [] };
        const many = PackViewsSchema.safeParse({
            ...views,
            timelines: Array.from({ length: STATE_LIMITS.timelines + 1 }, () => timeline),
        });
        expect(many.success).toBe(false);
    });

    it('refuses a timeline with too many entries', () => {
        const entry = { id: 'e', title: 't', when: 'w', status: 'now' };
        const parsed = PackViewsSchema.safeParse({
            ...views,
            timelines: [
                {
                    id: 't',
                    title: 'T',
                    entries: Array.from({ length: STATE_LIMITS.timelineEntries + 1 }, () => entry),
                },
            ],
        });
        expect(parsed.success).toBe(false);
    });
});

/* NETWORK-24: a trail comes from any screen and goes to every other, so it is bounded as a state is */
describe('MapTrailSchema bounds', () => {
    const waypoint = { world: [1, 2, 3] as [number, number, number] };
    const trail = { label: 'Nudge', waypoints: [waypoint] };
    const refusedAt = (value: unknown) => {
        const parsed = MapTrailSchema.safeParse(value);
        return parsed.success ? null : parsed.error.issues[0]?.path;
    };

    it('NETWORK-24: takes a trail at its limits', () => {
        expect(
            MapTrailSchema.safeParse({
                label: 'x'.repeat(STATE_LIMITS.textChars),
                objectiveId: 'o'.repeat(STATE_LIMITS.idChars),
                waypoints: Array.from({ length: STATE_LIMITS.trailWaypoints }, () => ({
                    ...waypoint,
                    landmarkId: 'l'.repeat(STATE_LIMITS.idChars),
                    layerId: 'y'.repeat(STATE_LIMITS.idChars),
                    label: 'w'.repeat(STATE_LIMITS.textChars),
                })),
            }).success,
        ).toBe(true);
    });

    it.each([
        ['its label', { ...trail, label: 'x'.repeat(STATE_LIMITS.textChars + 1) }, ['label']],
        [
            'its objective id',
            { ...trail, objectiveId: 'x'.repeat(STATE_LIMITS.idChars + 1) },
            ['objectiveId'],
        ],
        [
            'a waypoint landmark id',
            { ...trail, waypoints: [{ ...waypoint, landmarkId: 'x'.repeat(201) }] },
            ['waypoints', 0, 'landmarkId'],
        ],
        [
            'a waypoint layer id',
            { ...trail, waypoints: [{ ...waypoint, layerId: 'x'.repeat(201) }] },
            ['waypoints', 0, 'layerId'],
        ],
        [
            'a waypoint label',
            { ...trail, waypoints: [{ ...waypoint, label: 'x'.repeat(1001) }] },
            ['waypoints', 0, 'label'],
        ],
        [
            'the number of waypoints',
            {
                ...trail,
                waypoints: Array.from({ length: STATE_LIMITS.trailWaypoints + 1 }, () => waypoint),
            },
            ['waypoints'],
        ],
    ])('NETWORK-24: refuses %s over its limit', (_what, value, path) => {
        expect(refusedAt(value)).toEqual(path);
    });

    it('NETWORK-24: a screen sending a trail over a limit sends a message the daemon drops', () => {
        const message = (waypoints: number) => ({
            type: 'trail',
            trail: { ...trail, waypoints: Array.from({ length: waypoints }, () => waypoint) },
        });
        expect(ClientWsMessageSchema.safeParse(message(STATE_LIMITS.trailWaypoints)).success).toBe(
            true,
        );
        expect(
            ClientWsMessageSchema.safeParse(message(STATE_LIMITS.trailWaypoints + 1)).success,
        ).toBe(false);
    });
});

describe('SpotlightTargetSchema bounds', () => {
    it.each([
        ['objectiveId', STATE_LIMITS.idChars],
        ['landmarkId', STATE_LIMITS.idChars],
        ['label', STATE_LIMITS.textChars],
    ])('NETWORK-24: takes %s at its limit and refuses it over', (field, limit) => {
        expect(SpotlightTargetSchema.safeParse({ [field]: 'x'.repeat(limit) }).success).toBe(true);
        const over = SpotlightTargetSchema.safeParse({ [field]: 'x'.repeat(limit + 1) });
        expect(over.success).toBe(false);
        expect(
            ClientWsMessageSchema.safeParse({ type: 'spotlight', [field]: 'x'.repeat(limit + 1) })
                .success,
        ).toBe(false);
    });
});
