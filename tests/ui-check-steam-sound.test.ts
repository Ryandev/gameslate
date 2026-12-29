import { describe, expect, it } from 'vitest';
import { switchSoundProblems } from '../tools/ui-check-steam-sound.mjs';

/* STEAMENTRY-22: the judge of tools/ui-check-steam-sound.mjs (which runs muted) fails, on made-up
 * measurements, no sound, one before the PC's answer, the same sound for on and off, a sound in an
 * ordinary browser, and a run that never saw the switch change. */

const press = (on: boolean, changedAt: number | null, notes: [number, number][]) => ({
    on,
    changedAt,
    notes: notes.map(([hz, at]) => ({ hz, at })),
});
const up = press(true, 100, [
    [660, 130],
    [990, 200],
]);
const down = press(false, 900, [
    [494, 930],
    [330, 1000],
]);

describe('ui-check-steam-sound: the switch sounds, muted', () => {
    it('passes the Steam entry with a sound after each answer, different for on and off', () => {
        expect(switchSoundProblems('x', { steam: true, presses: [up, down], real: false })).toEqual(
            [],
        );
    });
    it('passes an ordinary browser that makes none', () => {
        expect(
            switchSoundProblems('x', {
                steam: false,
                presses: [press(true, 100, []), press(false, 900, [])],
                real: false,
            }),
        ).toEqual([]);
    });
    it('fails a switch with no sound, and one that began before the answer drew it', () => {
        const early = press(true, 100, [[660, 50]]);
        expect(
            switchSoundProblems('x', {
                steam: true,
                presses: [early, press(false, 900, [])],
                real: false,
            }),
        ).toEqual([
            "x: the sound for the switch going on began before the PC's answer drew it",
            'x: no sound for the switch going off',
        ]);
    });
    it('fails the same sound for on and off', () => {
        const same = press(false, 900, [
            [660, 930],
            [990, 1000],
        ]);
        expect(switchSoundProblems('x', { steam: true, presses: [up, same], real: false })).toEqual(
            ['x: the sounds for on and off are the same'],
        );
    });
    it('fails an ordinary browser that made a sound, and a real audio context', () => {
        expect(
            switchSoundProblems('x', { steam: false, presses: [up, down], real: false }),
        ).toEqual(['x: an ordinary browser made a sound (4 notes)']);
        expect(switchSoundProblems('x', { steam: true, presses: [up, down], real: true })).toEqual([
            'x: a real audio context was made: the check must run muted',
        ]);
    });
    it('fails a run that never saw the switch change', () => {
        expect(
            switchSoundProblems('x', {
                steam: true,
                presses: [up, press(false, null, [])],
                real: false,
            })[0],
        ).toContain('never met its subject');
    });
});
