import { describe, expect, it } from 'vitest';
import {
    newPadState,
    readPads,
    SETTLE_MS,
    step,
    unsettle,
    type PadReading,
    type PadState,
} from './padRules.js';

/* STEAMENTRY-04: PAIRING-68's rules for a controller's stray presses, on made-up readings (the
 * clock is a number here; the wiring through Settings on the real clock is SettingsPad.test.tsx) */

const none: PadReading = { a: false, b: false, dir: null, slots: new Set([0]) };
const reading = (over: Partial<PadReading>): PadReading => ({ ...none, ...over });
const pad = (pressed: number[], axes: number[] = [0, 0]) => ({
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })) as never,
    axes,
});

/** A state that has settled and been let go of at time 0, so the next frames count. */
function ready(): PadState {
    const s = newPadState(-SETTLE_MS - 1);
    step(s, 0, none);
    return s;
}

describe('readPads: what the pad says', () => {
    it('STEAMENTRY-03: the D-pad and the left stick past half give a direction, the stronger axis winning', () => {
        expect(readPads([pad([12])]).dir).toBe('up');
        expect(readPads([pad([13])]).dir).toBe('down');
        expect(readPads([pad([14])]).dir).toBe('left');
        expect(readPads([pad([15])]).dir).toBe('right');
        expect(readPads([pad([], [-0.9, 0.6])]).dir).toBe('left');
        expect(readPads([pad([], [0.6, 0.9])]).dir).toBe('down');
        expect(readPads([pad([], [0.5, 0.5])]).dir).toBeNull();
        expect(readPads([pad([], [0.3, -0.4])]).dir).toBeNull();
    });

    it('STEAMENTRY-03: A and B are read from a pad in any slot, and the slots listed are known', () => {
        const r = readPads([null, null, pad([0, 1])]);
        expect([r.a, r.b]).toEqual([true, true]);
        expect([...r.slots]).toEqual([2]);
    });
});

describe('step: the stray-press rules', () => {
    it('STEAMENTRY-03: a move gives a move, A a press, B a back, once for one press', () => {
        const s = ready();
        expect(step(s, 10, reading({ dir: 'down' }))).toEqual([{ kind: 'move', dir: 'down' }]);
        expect(step(s, 20, none)).toEqual([]);
        expect(step(s, 30, reading({ a: true }))).toEqual([{ kind: 'press' }]);
        expect(step(s, 40, reading({ a: true }))).toEqual([]);
        expect(step(s, 50, none)).toEqual([]);
        expect(step(s, 60, reading({ b: true }))).toEqual([{ kind: 'back' }]);
    });

    it('STEAMENTRY-04: a button held when the page loads does nothing until it is let go (the A that launched the entry)', () => {
        const s = newPadState(0);
        expect(step(s, 600, reading({ a: true }))).toEqual([]);
        expect(step(s, 700, reading({ a: true }))).toEqual([]);
        expect(step(s, 800, none)).toEqual([]);
        expect(step(s, 900, reading({ a: true }))).toEqual([{ kind: 'press' }]);
    });

    it('STEAMENTRY-04: a press in the half second after the page opens is ignored, and does not answer when the half second ends', () => {
        const s = newPadState(0);
        step(s, 10, none);
        expect(step(s, SETTLE_MS - 1, reading({ a: true }))).toEqual([]);
        expect(step(s, SETTLE_MS + 1, reading({ a: true }))).toEqual([]);
        step(s, SETTLE_MS + 50, none);
        expect(step(s, SETTLE_MS + 100, reading({ a: true }))).toEqual([{ kind: 'press' }]);
    });

    it('STEAMENTRY-04: showing again, gaining the focus or a question opening settles again and needs a let-go', () => {
        const s = ready();
        unsettle(s, 1000);
        expect(step(s, 1100, reading({ a: true }))).toEqual([]);
        expect(step(s, 1200, none)).toEqual([]);
        expect(step(s, 1300, reading({ a: true }))).toEqual([]);
        expect(step(s, 1000 + SETTLE_MS + 10, none)).toEqual([]);
        expect(step(s, 1000 + SETTLE_MS + 20, reading({ a: true }))).toEqual([{ kind: 'press' }]);
    });

    it('STEAMENTRY-04: a pad the browser lists late, with a button held, must let go first (an empty list is not a let-go)', () => {
        const s = ready();
        expect(step(s, 10, { ...none, slots: new Set() })).toEqual([]);
        expect(step(s, 20, reading({ a: true }))).toEqual([]);
        expect(step(s, 30, reading({ a: true }))).toEqual([]);
        expect(step(s, 40, none)).toEqual([]);
        expect(step(s, 50, reading({ a: true }))).toEqual([{ kind: 'press' }]);
    });

    it('STEAMENTRY-04: B wins over A, and a direction with A in one frame presses nothing', () => {
        const s = ready();
        expect(step(s, 10, reading({ a: true, b: true }))).toEqual([{ kind: 'back' }]);
        step(s, 20, none);
        expect(step(s, 30, reading({ a: true, dir: 'right' }))).toEqual([
            { kind: 'move', dir: 'right' },
        ]);
    });

    it('STEAMENTRY-03: a direction held moves again after a pause, then steadily, and a new direction at once', () => {
        const s = ready();
        const down = reading({ dir: 'down' });
        expect(step(s, 10, down)).toHaveLength(1);
        expect(step(s, 200, down)).toEqual([]);
        expect(step(s, 500, down)).toHaveLength(1);
        expect(step(s, 560, down)).toEqual([]);
        expect(step(s, 660, down)).toHaveLength(1);
        expect(step(s, 670, reading({ dir: 'up' }))).toEqual([{ kind: 'move', dir: 'up' }]);
    });
});
