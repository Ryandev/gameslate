import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { switchSoundProblems } from '../tools/ui-check-steam-sound.mjs';

/* STEAMENTRY-22: the judge of tools/ui-check-steam-sound.mjs (which runs muted, with the PC's answer
 * held) fails, on made-up measurements, no sound, one made at the press, one made while the switch still
 * showed its old state, the same sound for on and off, a sound in an ordinary browser, and a run that never
 * saw the switch change or never held the answer. */

const press = (
    before: 'true' | 'false',
    notes: [number, 'true' | 'false'][],
    over: { notesDuring?: number; shownDuring?: string; changedAt?: number | null } = {},
) => ({
    on: before === 'false',
    before,
    changedAt: over.changedAt === undefined ? 900 : over.changedAt,
    during: { shown: over.shownDuring ?? before, notes: over.notesDuring ?? 0 },
    notes: notes.map(([hz, shown]) => ({ hz, shown })),
});
const up = press('false', [
    [660, 'true'],
    [990, 'true'],
]);
const down = press('true', [
    [494, 'false'],
    [330, 'false'],
]);

describe('ui-check-steam-sound: the switch sounds, muted, the answer held', () => {
    it('passes the Steam entry with a sound once the switch shows its new state, different for on and off', () => {
        expect(switchSoundProblems('x', { steam: true, presses: [up, down], real: false })).toEqual(
            [],
        );
    });
    it('passes an ordinary browser that makes none', () => {
        expect(
            switchSoundProblems('x', {
                steam: false,
                presses: [press('false', []), press('true', [])],
                real: false,
            }),
        ).toEqual([]);
    });
    it('fails a sound made at the press, while the PC had not answered', () => {
        const atPress = press('false', [[660, 'false']], { notesDuring: 2 });
        expect(
            switchSoundProblems('x', { steam: true, presses: [atPress, down], real: false }),
        ).toEqual(['x: a sound for the switch going on began before the PC answered']);
    });
    it('fails a sound that began while the switch still showed its old state, and no sound at all', () => {
        const old = press('false', [[660, 'false']]);
        expect(
            switchSoundProblems('x', {
                steam: true,
                presses: [old, press('true', [])],
                real: false,
            }),
        ).toEqual([
            'x: the sound for the switch going on began while it still showed its old state',
            'x: no sound for the switch going off',
        ]);
    });
    it('fails the same sound for on and off', () => {
        const same = press('true', [
            [660, 'false'],
            [990, 'false'],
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
    it('fails a run that never saw the switch change, or that did not hold the answer', () => {
        expect(
            switchSoundProblems('x', {
                steam: true,
                presses: [up, press('true', [], { changedAt: null })],
                real: false,
            })[0],
        ).toContain('never met its subject');
        const quick = press('false', [[660, 'true']], { shownDuring: 'true' });
        expect(
            switchSoundProblems('x', { steam: true, presses: [quick, down], real: false })[0],
        ).toContain("while the PC's answer was held");
    });
});

describe('STEAMENTRY-22: no check makes a real sound', () => {
    it('every ui-check that opens the Steam entry (?steam) runs with the muted audio context', () => {
        const dir = path.join(__dirname, '..', 'tools');
        const opening = readdirSync(dir).filter(
            f =>
                /^ui-check-.*\.mjs$/.test(f) &&
                f !== 'ui-check-muted-audio.mjs' &&
                readFileSync(path.join(dir, f), 'utf8').includes('?steam'),
        );
        expect(opening).toContain('ui-check-steam-settings.mjs');
        for (const f of opening)
            expect(readFileSync(path.join(dir, f), 'utf8'), f).toContain('installMutedAudio');
    });
});
