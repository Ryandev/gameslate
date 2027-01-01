import { describe, expect, it } from 'vitest';
import { EngineStops } from './engine-stops.js';
import { CLOSE_AFTER_MS } from './opener-keys.js';

describe('PLUGINLOAD-32: how often a plugin may be stopped in one game', () => {
    it('PLUGINLOAD-32: the first stop leaves it a restart, the second leaves it off, and no other plugin', () => {
        const stops = new EngineStops();
        expect(stops.note('a', 0)).toBe(false);
        expect(stops.staysOff('a', 1)).toBe(false);
        expect(stops.note('a', 2)).toBe(true);
        for (let now = 0; now < 50 * CLOSE_AFTER_MS; now += 1000)
            expect(stops.staysOff('a', now)).toBe(true);
        expect(stops.staysOff('b', 3)).toBe(false);
    });

    it('PLUGINLOAD-32: a stop is remembered for as long as its game is read, however long after the next comes', () => {
        const stops = new EngineStops();
        stops.sessionMade('a');
        stops.note('a', 0);
        expect(stops.staysOff('a', 100 * CLOSE_AFTER_MS)).toBe(false);
        expect(stops.note('a', 200 * CLOSE_AFTER_MS)).toBe(true);
        expect(stops.staysOff('a', 300 * CLOSE_AFTER_MS)).toBe(true);
    });

    it('PLUGINLOAD-32: the next game starts anew, whether the last was read or only asked for', () => {
        const read = new EngineStops();
        read.sessionMade('a');
        read.note('a', 0);
        read.note('a', 1);
        read.readingEnded('a');
        expect(read.staysOff('a', 2)).toBe(false);
        const neverRead = new EngineStops();
        neverRead.note('a', 0);
        neverRead.note('a', 1);
        /* a try that made no session ends no game */
        neverRead.readingEnded('a');
        expect(neverRead.staysOff('a', 2)).toBe(true);
        expect(neverRead.staysOff('a', 2 + CLOSE_AFTER_MS)).toBe(false);
        const wrapped = new EngineStops();
        wrapped.note('a', 0);
        wrapped.note('a', 1);
        wrapped.gameOver('a');
        expect(wrapped.staysOff('a', 2)).toBe(false);
    });
});
