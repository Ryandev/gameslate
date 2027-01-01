import type { GameState } from '../types-schema.js';
import { describe, expect, it } from 'vitest';
import { diffGameState } from './state-diff-schema.js';

const pos = { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 1 };
const enemy = { id: 'e1', label: 'Guard', x: 0, y: 0, z: 0, roomId: 1 };
const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'a',
    position: pos,
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [enemy],
};
const diff = (change: Partial<GameState>) => diffGameState(base, { ...base, ...change });

describe('diffGameState', () => {
    it('identical samples (apart from the sample time) give no patch', () => {
        expect(diff({ provenance: { source: 'ram', asOf: 123 } })).toEqual({
            patch: {},
            removed: [],
            discrete: false,
            live: false,
        });
    });

    it.each<[string, Partial<GameState>]>([
        ['phase', { phase: 'paused' }],
        ['difficulty', { difficulty: 'hard' }],
        ['variant', { variant: 'randomizer' }],
        ['equipped', { equipped: 'bow' }],
        ['inventory', { inventory: ['bow'] }],
        ['objectives', { objectives: { o1: 'complete' } }],
        ['flags', { flags: { f: true } }],
        ['flagSets', { flagSets: { owls: [1] } }],
    ])('%s is a discrete change', (_name, change) => {
        expect(diff(change)).toEqual({ patch: change, removed: [], discrete: true, live: false });
    });

    it('counters are a live change', () => {
        const change = { counters: { clock_minutes: 361 } };
        expect(diff(change)).toEqual({ patch: change, removed: [], discrete: false, live: true });
    });

    it.each<[string, GameState['position'], boolean]>([
        ['moved 0.25', { ...pos, x: 0.25 }, true],
        ['jitter 0.2', { ...pos, x: 0.2 }, false],
        ['turned 2°', { ...pos, headingDeg: 2 }, true],
        ['turned 1°', { ...pos, headingDeg: 1 }, false],
        ['359° is 1° from 0°', { ...pos, headingDeg: 359 }, false],
        ['changed room', { ...pos, roomId: 2 }, true],
        ['lost position', null, true],
    ])('position: %s', (_name, position, patched) => {
        const d = diff({ position });
        expect(d.live).toBe(patched);
        expect(d.discrete).toBe(false);
        expect('position' in d.patch).toBe(patched);
    });

    it.each<[string, GameState['enemies'], 'none' | 'live' | 'discrete']>([
        ['walked 0.6', [{ ...enemy, x: 0.6 }], 'live'],
        ['jitter 0.5', [{ ...enemy, x: 0.5 }], 'none'],
        ['changed room', [{ ...enemy, roomId: 2 }], 'discrete'],
        ['replaced', [{ ...enemy, id: 'e2' }], 'discrete'],
        ['one more', [enemy, { ...enemy, id: 'e2' }], 'discrete'],
        ['emptied', [], 'discrete'],
    ])('enemies: %s', (_name, enemies, kind) => {
        const d = diff({ enemies });
        expect(d.discrete).toBe(kind === 'discrete');
        expect(d.live).toBe(kind === 'live');
        expect('enemies' in d.patch).toBe(kind !== 'none');
        expect(d.removed).toEqual([]);
    });

    const p2 = { player: 2, locationId: 'a', position: { x: 0, y: 0, z: 0, headingDeg: 0 } };
    it.each<[string, GameState['partners'], 'none' | 'live' | 'discrete']>([
        ['walked 0.6', [{ ...p2, position: { ...p2.position, x: 0.6 } }], 'live'],
        ['turned 2°', [{ ...p2, position: { ...p2.position, headingDeg: 2 } }], 'live'],
        [
            'turned through north',
            [{ ...p2, position: { ...p2.position, headingDeg: 359 } }],
            'none',
        ],
        ['jitter 0.5', [{ ...p2, position: { ...p2.position, x: 0.5 } }], 'none'],
        ['heading now unknown', [{ ...p2, position: { x: 0, y: 0, z: 0 } }], 'live'],
        ['went elsewhere', [{ player: 2, locationId: 'b' }], 'discrete'],
        ['lost their position', [{ player: 2, locationId: 'a' }], 'discrete'],
        ['renumbered', [{ ...p2, player: 3 }], 'discrete'],
        ['one joined', [p2, { player: 3 }], 'discrete'],
        ['left', [], 'discrete'],
    ])('COOP-01: partners: %s', (_name, partners, kind) => {
        const d = diffGameState({ ...base, partners: [p2] }, { ...base, partners });
        expect(d.discrete).toBe(kind === 'discrete');
        expect(d.live).toBe(kind === 'live');
        expect('partners' in d.patch).toBe(kind !== 'none');
        if (kind !== 'none') expect(d.patch.partners).toBe(partners);
    });

    /* JSON drops an `undefined` value, so a removal must be named or clients keep the old one */
    it.each<[string, Partial<GameState>, GameState]>([
        ['enemies', { enemies: undefined }, base],
        ['npcs', { npcs: undefined }, { ...base, npcs: [enemy] }],
        ['counters', { counters: undefined }, { ...base, counters: { hearts: 3 } }],
        ['variant', { variant: undefined }, { ...base, variant: 'randomizer' }],
        ['flagSets', { flagSets: undefined }, { ...base, flagSets: { owls: [1] } }],
        ['inventory', { inventory: undefined }, { ...base, inventory: ['sword'] }],
        ['partners', { partners: undefined }, { ...base, partners: [{ player: 2 }] }],
    ])('%s going absent is a named, discrete removal', (field, change, prev) => {
        const d = diffGameState(prev, { ...prev, ...change });
        expect(d.removed).toEqual([field]);
        expect(field in d.patch).toBe(false);
        expect(d.discrete).toBe(true);
    });

    it('a new location is not patched (it sends state:full instead)', () => {
        expect(diff({ locationId: 'b' }).patch).toEqual({});
    });
});

describe('MAP-115: an enemy that is hit, standing still', () => {
    const hurt = (left: number, full?: number): Partial<GameState> => ({
        enemies: [{ ...enemy, health: { left, full } }],
    });
    const from = (a: Partial<GameState>, b: Partial<GameState>) =>
        diffGameState({ ...base, ...a }, { ...base, ...b });

    it('reaches the phone as a live change', () => {
        const d = from(hurt(100, 100), hurt(60, 100));
        expect(d.patch.enemies).toEqual(hurt(60, 100).enemies);
        expect(d).toMatchObject({ live: true, discrete: false });
    });

    it('is a live change when the full amount becomes known', () => {
        expect(from(hurt(60), hurt(60, 100))).toMatchObject({ live: true, discrete: false });
    });

    it('is no change when it is the same', () => {
        expect(from(hurt(60, 100), hurt(60, 100)).patch).toEqual({});
    });

    it('is a discrete change when an enemy becomes a boss', () => {
        const d = from({}, { enemies: [{ ...enemy, boss: true }] });
        expect(d).toMatchObject({ discrete: true });
    });
});

describe('MAP-191: an enemy that stands still but is placed or named differently', () => {
    const only = (e: { cell?: string; label?: string; headingDeg?: number }) => ({
        enemies: [{ ...enemy, ...e }],
    });
    const from = (a: Partial<GameState>, b: Partial<GameState>) =>
        diffGameState({ ...base, ...a }, { ...base, ...b });

    it.each<[string, Partial<GameState>, Partial<GameState>]>([
        ['another cell', only({ cell: 'a' }), only({ cell: 'b' })],
        ['its cell gone', only({ cell: 'a' }), only({})],
        ['a cell appearing', only({}), only({ cell: 'a' })],
        ['another label', only({ label: 'Guard' }), only({ label: 'Captain' })],
    ])('%s is a discrete change', (_name, a, b) => {
        const d = from(a, b);
        expect(d.patch.enemies).toEqual(b.enemies);
        expect(d).toMatchObject({ discrete: true, live: false });
    });

    it.each<[string, Partial<GameState>, Partial<GameState>, boolean]>([
        ['turned 90°', only({ headingDeg: 0 }), only({ headingDeg: 90 }), true],
        ['facing appearing', only({}), only({ headingDeg: 90 }), true],
        ['facing gone', only({ headingDeg: 90 }), only({}), true],
        ['jitter 1°', only({ headingDeg: 0 }), only({ headingDeg: 1 }), false],
        ['359° is 1° from 0°', only({ headingDeg: 0 }), only({ headingDeg: 359 }), false],
    ])('facing: %s', (_name, a, b, patched) => {
        const d = from(a, b);
        expect('enemies' in d.patch).toBe(patched);
        expect(d).toMatchObject({ discrete: false, live: patched });
    });

    it('the same cell is no change', () => {
        expect(from(only({ cell: 'a' }), only({ cell: 'a' })).patch).toEqual({});
    });
});
