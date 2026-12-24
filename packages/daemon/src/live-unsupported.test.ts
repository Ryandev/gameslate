import { describe, expect, it } from 'vitest';
import { newLiveSession } from './live-session.js';
import { setUnsupported, unsupportedFrame } from './live-unsupported.js';

describe('the line saying a running game cannot be read', () => {
    it('SETTINGS-119: it is set, said only when it changes, and taken back only while it is still the one shown', () => {
        const live = newLiveSession();
        expect(setUnsupported(live, 'Not read: you chose Never for A with B.')).toBe(true);
        expect(setUnsupported(live, 'Not read: you chose Never for A with B.')).toBe(false);
        expect(setUnsupported(live, null, 'another line')).toBe(false);
        expect(live.unsupportedBuild).toBe('Not read: you chose Never for A with B.');
        expect(setUnsupported(live, null, 'Not read: you chose Never for A with B.')).toBe(true);
        expect(live.unsupportedBuild).toBeNull();
        expect(setUnsupported(live, null)).toBe(false);
    });
});

describe('setUnsupported with a version notice', () => {
    const found = { gameId: 'ship-of-harkinian', buildId: 'abc' };

    it("SHELL-33: keeps the notice, made from the core's own list, with its line, and takes both back together", () => {
        const live = newLiveSession();
        expect(setUnsupported(live, 'line', undefined, found)).toBe(true);
        expect(live.unsupportedVersion).toMatchObject({
            game: 'The Legend of Zelda: Ocarina of Time (Ship of Harkinian)',
            buildId: 'abc',
        });
        expect(unsupportedFrame(live)).toMatchObject({
            detail: 'line',
            version: { buildId: 'abc' },
        });
        expect(setUnsupported(live, null)).toBe(true);
        expect(live.unsupportedVersion).toBeNull();
        expect(unsupportedFrame(live)).toEqual({ type: 'game:unsupported', detail: null });
    });

    it('SHELL-33: a line with no version leaves none behind from the line before', () => {
        const live = newLiveSession();
        setUnsupported(live, 'first', undefined, found);
        setUnsupported(live, 'second');
        expect(live.unsupportedBuild).toBe('second');
        expect(live.unsupportedVersion).toBeNull();
    });

    it('SHELL-33: the same line gains the plain words when an emulator starts, and loses them when it quits, each said once', () => {
        const live = newLiveSession();
        expect(setUnsupported(live, 'line')).toBe(true);
        expect(live.unsupportedVersion).toBeNull();
        expect(setUnsupported(live, 'line', undefined, found)).toBe(true);
        expect(live.unsupportedVersion).not.toBeNull();
        expect(setUnsupported(live, 'line', undefined, found)).toBe(false);
        expect(setUnsupported(live, 'line')).toBe(true);
        expect(live.unsupportedVersion).toBeNull();
    });
});
