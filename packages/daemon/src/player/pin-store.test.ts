import type { CustomMapPin } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { MAX_BUFFERED_BYTES } from '../http/ws-limits.js';
import {
    boundCompletedPins,
    boundCustomPins,
    deleteCustomPin,
    MAX_COMPLETED_PINS_PER_GAME,
    MAX_COMPLETED_PINS_TOTAL,
    MAX_CUSTOM_PINS_PER_GAME,
    MAX_CUSTOM_PINS_TOTAL,
    MAX_GAMES_WITH_PINS,
    resetGamePins,
    setPinDone,
    upsertCustomPin,
} from './pin-store.js';

const note = (id: string, extra: Partial<CustomMapPin> = {}): CustomMapPin => ({
    id,
    locationId: 'town',
    layerId: 'l0',
    u: 0.5,
    v: 0.5,
    world: [0, 0, 0],
    label: 'Note',
    createdAt: 0,
    ...extra,
});

describe('setPinDone', () => {
    it('marks and unmarks, trimming ids', () => {
        const marked = setPinDone({}, ' g ', ' town:chest ', true);
        expect(marked).toEqual({ g: ['town:chest'] });
        expect(setPinDone(marked ?? {}, 'g', 'town:chest', false)).toEqual({});
    });
    it.each([
        ['empty game', '', 'k'],
        ['empty key', 'g', '  '],
        ['game id too long', 'g'.repeat(81), 'k'],
        ['key too long', 'g', 'k'.repeat(161)],
    ])('rejects %s', (_name, gid, key) => {
        expect(setPinDone({}, gid, key, true)).toBeNull();
    });
    it('keeps the most recent marks per game', () => {
        const many = Array.from({ length: MAX_COMPLETED_PINS_PER_GAME }, (_, i) => `k${i}`);
        const next = setPinDone({ g: many }, 'g', 'newest', true);
        expect(next?.g).toHaveLength(MAX_COMPLETED_PINS_PER_GAME);
        expect(next?.g.at(-1)).toBe('newest');
        expect(next?.g[0]).toBe('k1');
    });
    it('does not touch other games', () => {
        expect(setPinDone({ other: ['x'] }, 'g', 'k', true)).toEqual({ other: ['x'], g: ['k'] });
    });
});

describe('resetGamePins', () => {
    it('clears one game', () => {
        expect(resetGamePins({ g: ['a'], h: ['b'] }, 'g')).toEqual({ h: ['b'] });
    });
    it('a game with nothing marked is no change', () => {
        expect(resetGamePins({ h: ['b'] }, 'g')).toBeNull();
    });
});

describe('upsertCustomPin', () => {
    it('adds, then replaces by id, trimming label and dropping a blank note', () => {
        const added = upsertCustomPin({}, 'g', note('n1', { label: ' Hookshot ', note: '  ' }));
        expect(added?.g).toEqual([{ ...note('n1'), label: 'Hookshot', note: undefined }]);
        const replaced = upsertCustomPin(added ?? {}, 'g', note('n1', { label: 'Bow' }));
        expect(replaced?.g.map(p => p.label)).toEqual(['Bow']);
    });
    it('rejects a blank label', () => {
        expect(upsertCustomPin({}, 'g', note('n1', { label: ' ' }))).toBeNull();
    });
});

describe('deleteCustomPin', () => {
    it('removes the note and its done mark', () => {
        const result = deleteCustomPin(
            { custom: { g: [note('n1'), note('n2')] }, completed: { g: ['town:n1', 'town:x'] } },
            'g',
            'n1',
        );
        expect(result).toEqual({ custom: { g: [note('n2')] }, completed: { g: ['town:x'] } });
    });
    it('the last note removes the game; an unmarked note leaves done marks alone', () => {
        const result = deleteCustomPin(
            { custom: { g: [note('n1')] }, completed: { g: ['town:x'] } },
            'g',
            'n1',
        );
        expect(result).toEqual({ custom: {}, completed: null });
    });
    it('a game with no notes is no change', () => {
        expect(deleteCustomPin({ custom: {}, completed: {} }, 'g', 'n1')).toBeNull();
    });
});

/* NETWORK-24: any device may write pins and every screen is sent them all in its welcome, so the
 * records are bounded in all, not only per game */
describe('the records are bounded in all', () => {
    const games = (n: number) => Array.from({ length: n }, (_, i) => `game-${i}`);

    it('NETWORK-24: a new game past the games limit is refused, a game already held is not', () => {
        const held = Object.fromEntries(games(MAX_GAMES_WITH_PINS).map(g => [g, [note('a')]]));
        expect(upsertCustomPin(held, 'one-too-many', note('b'))).toBeNull();
        expect(setPinDone({}, 'x', 'k', true)).not.toBeNull();
        const done = Object.fromEntries(games(MAX_GAMES_WITH_PINS).map(g => [g, ['k']]));
        expect(setPinDone(done, 'one-too-many', 'k', true)).toBeNull();
        expect(setPinDone(done, 'game-0', 'k2', true)?.['game-0']).toEqual(['k', 'k2']);
        expect(upsertCustomPin(held, 'game-0', note('b'))?.['game-0']).toHaveLength(2);
    });

    it('NETWORK-24: a note or mark past the total is refused; replacing a note and unmarking are not', () => {
        const perGame = MAX_CUSTOM_PINS_PER_GAME;
        const fullCustom = Object.fromEntries(
            games(MAX_CUSTOM_PINS_TOTAL / perGame).map(g => [
                g,
                Array.from({ length: perGame }, (_, i) => note(`n${i}`)),
            ]),
        );
        expect(upsertCustomPin(fullCustom, 'extra', note('x'))).toBeNull();
        expect(
            upsertCustomPin(fullCustom, 'game-0', note('n0', { label: 'Renamed' })),
        ).not.toBeNull();
        const perMarks = MAX_COMPLETED_PINS_PER_GAME;
        const fullDone = Object.fromEntries(
            games(Math.ceil(MAX_COMPLETED_PINS_TOTAL / perMarks)).map((g, i) => [
                g,
                Array.from(
                    { length: Math.min(perMarks, MAX_COMPLETED_PINS_TOTAL - i * perMarks) },
                    (_, k) => `k${k}`,
                ),
            ]),
        );
        expect(setPinDone(fullDone, 'game-0', 'new', true)).toBeNull();
        expect(setPinDone(fullDone, 'game-0', 'k0', true)).not.toBeNull();
        expect(setPinDone(fullDone, 'game-0', 'k0', false)).not.toBeNull();
    });

    it('NETWORK-24: records read from a file are cut to the same bounds', () => {
        const custom = Object.fromEntries(
            games(MAX_GAMES_WITH_PINS + 50).map(g => [g, [note('a'), note('b')]]),
        );
        const bounded = boundCustomPins(custom);
        expect(Object.keys(bounded)).toHaveLength(MAX_GAMES_WITH_PINS);
        const lots = Object.fromEntries(
            games(10).map(g => [
                g,
                Array.from({ length: MAX_CUSTOM_PINS_PER_GAME }, (_, i) => note(`n${i}`)),
            ]),
        );
        const total = Object.values(boundCustomPins(lots)).flat().length;
        expect(total).toBe(MAX_CUSTOM_PINS_TOTAL);
        const marks = Object.fromEntries(
            games(10).map(g => [
                g,
                Array.from({ length: MAX_COMPLETED_PINS_PER_GAME }, (_, i) => `k${i}`),
            ]),
        );
        expect(Object.values(boundCompletedPins(marks)).flat()).toHaveLength(
            MAX_COMPLETED_PINS_TOTAL,
        );
        expect(boundCompletedPins({ g: ['a'] })).toEqual({ g: ['a'] });
    });

    it("NETWORK-24: the most the records can hold is well under a screen's queue line", () => {
        const worst = note('i'.repeat(80), {
            locationId: 'l'.repeat(80),
            layerId: 'y'.repeat(80),
            label: 'L'.repeat(120),
            note: 'n'.repeat(400),
            world: [-123456.789, -123456.789, -123456.789],
        });
        const custom = JSON.stringify(
            Object.fromEntries(
                games(MAX_CUSTOM_PINS_TOTAL / MAX_CUSTOM_PINS_PER_GAME).map(g => [
                    g,
                    Array.from({ length: MAX_CUSTOM_PINS_PER_GAME }, () => worst),
                ]),
            ),
        );
        const done = JSON.stringify({
            g: Array.from({ length: MAX_COMPLETED_PINS_TOTAL }, () => 'k'.repeat(160)),
        });
        expect(custom.length + done.length).toBeLessThan(MAX_BUFFERED_BYTES * 0.9);
    });
});
