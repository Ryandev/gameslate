import { guardNotNull, type CustomMapPin } from '@gameslate/sdk';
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
    PIN_LIMITS,
    UNPAIRED_PIN_LIMITS,
    resetGamePins,
    setPinDone,
    setPinDoneWithin,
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
        const marks = next?.g;
        guardNotNull(marks, 'the game has no marks');
        expect(marks).toHaveLength(MAX_COMPLETED_PINS_PER_GAME);
        expect(marks.at(-1)).toBe('newest');
        expect(marks[0]).toBe('k1');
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
        const pins = replaced?.g;
        guardNotNull(pins, 'the game has no pins');
        expect(pins.map(p => p.label)).toEqual(['Bow']);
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

/* NETWORK-25: any device may write pins and every screen is sent them all in its welcome, so the
 * records are bounded in all, not only per game */
describe('the records are bounded in all', () => {
    const games = (n: number) => Array.from({ length: n }, (_, i) => `game-${i}`);

    it('NETWORK-25: a new game past the games limit is refused, a game already held is not', () => {
        const held = Object.fromEntries(games(MAX_GAMES_WITH_PINS).map(g => [g, [note('a')]]));
        expect(upsertCustomPin(held, 'one-too-many', note('b'))).toBeNull();
        expect(setPinDone({}, 'x', 'k', true)).not.toBeNull();
        const done = Object.fromEntries(games(MAX_GAMES_WITH_PINS).map(g => [g, ['k']]));
        expect(setPinDone(done, 'one-too-many', 'k', true)).toBeNull();
        expect(setPinDone(done, 'game-0', 'k2', true)?.['game-0']).toEqual(['k', 'k2']);
        expect(upsertCustomPin(held, 'game-0', note('b'))?.['game-0']).toHaveLength(2);
    });

    it('NETWORK-25: a note or mark past the total is refused; replacing a note and unmarking are not', () => {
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

    it('NETWORK-25: records read from a file are cut to the same bounds', () => {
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

    it("NETWORK-25: the most the records can hold is well under a screen's queue line", () => {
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

describe('what unpaired devices may use, and the worst character', () => {
    /* a control character is six characters in JSON: the worst a count of notes can weigh */
    const heavy = (id: string) =>
        note(id, {
            id: `${id}${'\u0001'.repeat(80 - id.length)}`,
            locationId: '\u0001'.repeat(80),
            layerId: '\u0001'.repeat(80),
            label: '\u0001'.repeat(120),
            note: '\u0001'.repeat(400),
        });

    function fillCustom(limits: typeof PIN_LIMITS): Record<string, ReturnType<typeof note>[]> {
        let records: Record<string, ReturnType<typeof note>[]> = {};
        for (let n = 0; n < 5000; n++) {
            const next = upsertCustomPin(records, `game-${n % 50}`, heavy(`n${n}`), limits);
            if (next === null) return records;
            records = next;
        }
        throw new Error('never refused');
    }

    it('NETWORK-25: notes of the worst character stop at the JSON bound, on write', () => {
        const records = fillCustom(PIN_LIMITS);
        expect(JSON.stringify(records).length).toBeLessThanOrEqual(PIN_LIMITS.customChars);
        expect(Object.values(records).flat().length).toBeLessThan(MAX_CUSTOM_PINS_TOTAL);
    });

    it('NETWORK-25: marks of the worst character stop at the JSON bound, on write', () => {
        let records: Record<string, string[]> = {};
        for (let n = 0; n < 9000; n++) {
            const key = `${n}`.padEnd(160, '\u0001');
            const next = setPinDone(records, `game-${n % 100}`, key, true);
            if (next === null) break;
            records = next;
        }
        expect(JSON.stringify(records).length).toBeLessThanOrEqual(PIN_LIMITS.completedChars);
        expect(Object.values(records).flat().length).toBeLessThan(MAX_COMPLETED_PINS_TOTAL);
    });

    it('NETWORK-25: records read from a file are cut to the JSON bound too, keeping the newest', () => {
        const file = { g: Array.from({ length: 400 }, (_, i) => heavy(`n${i}`)) };
        const bounded = boundCustomPins(file);
        const kept = bounded.g ?? [];
        expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(PIN_LIMITS.customChars);
        expect(kept.length).toBeGreaterThan(0);
        expect(kept.length).toBeLessThan(400);
        expect(kept.at(-1)?.id).toBe(file.g[399]?.id);
    });

    it('NETWORK-25: an over-full file keeps its newest games and entries, not its first', () => {
        const games = Object.fromEntries(
            Array.from({ length: MAX_GAMES_WITH_PINS + 20 }, (_, i) => [`game-${i}`, [`k${i}`]]),
        );
        const kept = Object.keys(boundCompletedPins(games));
        expect(kept).toHaveLength(MAX_GAMES_WITH_PINS);
        expect(kept[0]).toBe('game-20');
        expect(kept.at(-1)).toBe(`game-${MAX_GAMES_WITH_PINS + 19}`);
        const perGame = MAX_COMPLETED_PINS_PER_GAME;
        const marks = Object.fromEntries(
            Array.from({ length: 4 }, (_, g) => [
                `g${g}`,
                Array.from({ length: perGame }, (_, i) => `k${g}-${i}`),
            ]),
        );
        const cut = boundCompletedPins(marks);
        expect(Object.values(cut).flat()).toHaveLength(MAX_COMPLETED_PINS_TOTAL);
        expect(cut.g0).toHaveLength(MAX_COMPLETED_PINS_TOTAL - 3 * perGame);
        expect(cut.g0?.at(-1)).toBe(`k0-${perGame - 1}`);
        expect(cut.g3?.at(-1)).toBe(`k3-${perGame - 1}`);
    });

    it('NETWORK-25: a file whose JSON is exactly at the limit is not cut when read, and one character over loses only the oldest', () => {
        const marks = { a: ['k1', 'k2', 'k3'], b: ['k4'], c: ['k5', 'k6'] };
        const exact = JSON.stringify(marks).length;
        expect(boundCompletedPins(marks, { ...PIN_LIMITS, completedChars: exact })).toEqual(marks);
        const notes = { a: [note('n1'), note('n2')], b: [note('n3')] };
        const noteChars = JSON.stringify(notes).length;
        expect(boundCustomPins(notes, { ...PIN_LIMITS, customChars: noteChars })).toEqual(notes);
        const over = boundCompletedPins(marks, { ...PIN_LIMITS, completedChars: exact - 1 });
        expect(over).toEqual({ a: ['k2', 'k3'], b: ['k4'], c: ['k5', 'k6'] });
    });

    it('NETWORK-25: a game list over its per-game limit is cut by the bound, so the file reads as changed', () => {
        const marks = {
            g: Array.from({ length: MAX_COMPLETED_PINS_PER_GAME + 3 }, (_, i) => `k${i}`),
        };
        const list = boundCompletedPins(marks).g ?? [];
        expect(list).toHaveLength(MAX_COMPLETED_PINS_PER_GAME);
        expect(list[0]).toBe('k3');
    });

    it("NETWORK-27: a note written is its game's newest, so a file over the games limit cuts the oldest game and not it", () => {
        const held: Record<string, CustomMapPin[]> = Object.fromEntries(
            Array.from({ length: MAX_GAMES_WITH_PINS }, (_, i) => [`game-${i}`, [note('a')]]),
        );
        const written = upsertCustomPin(held, 'game-0', note('b'));
        expect(Object.keys(written ?? {}).at(-1)).toBe('game-0');
        const grown = { ...written, extra: [note('c')] };
        const kept = boundCustomPins(grown);
        expect(Object.keys(kept)).toHaveLength(MAX_GAMES_WITH_PINS);
        expect(kept['game-0']).toHaveLength(2);
        expect(kept['game-1']).toBeUndefined();
    });

    it('NETWORK-27: with a game at its notes limit, editing the oldest note and adding one drops an older note, not the edited one', () => {
        const full = {
            g: Array.from({ length: MAX_CUSTOM_PINS_PER_GAME }, (_, i) => note(`n${i}`)),
        };
        const edited = upsertCustomPin(full, 'g', note('n0', { label: 'edited' }));
        const grown = upsertCustomPin(edited ?? {}, 'g', note('fresh'));
        const ids = grown?.g?.map(p => p.id) ?? [];
        expect(ids).toHaveLength(MAX_CUSTOM_PINS_PER_GAME);
        expect(ids).toContain('n0');
        expect(ids).not.toContain('n1');
        expect(grown?.g?.find(p => p.id === 'n0')?.label).toBe('edited');
        expect(ids.at(-1)).toBe('fresh');
    });

    it('NETWORK-25: with the unpaired share full, a note and a mark from the PC or a paired device are kept', () => {
        const unpaired = fillCustom(UNPAIRED_PIN_LIMITS);
        expect(upsertCustomPin(unpaired, 'game-0', heavy('more'), UNPAIRED_PIN_LIMITS)).toBeNull();
        expect(upsertCustomPin(unpaired, 'game-0', note('mine'))?.['game-0']).toContainEqual(
            note('mine'),
        );
        expect(upsertCustomPin(unpaired, 'a-new-game', note('mine'))).not.toBeNull();
        let marks: Record<string, string[]> = {};
        for (let n = 0; n < 9000; n++) {
            const next = setPinDoneWithin(UNPAIRED_PIN_LIMITS, marks, {
                gameId: `game-${n % 50}`,
                pinKey: `k${n}`,
                done: true,
            });
            if (next === null) break;
            marks = next;
        }
        expect(
            setPinDoneWithin(UNPAIRED_PIN_LIMITS, marks, {
                gameId: 'game-0',
                pinKey: 'more',
                done: true,
            }),
        ).toBeNull();
        expect(setPinDone(marks, 'game-0', 'mine', true)?.['game-0']).toContain('mine');
        expect(setPinDone(marks, 'a-new-game', 'mine', true)).not.toBeNull();
    });
});
