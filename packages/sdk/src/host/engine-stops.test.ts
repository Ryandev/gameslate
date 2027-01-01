import { describe, expect, it } from 'vitest';
import { EngineStops } from './engine-stops.js';

const CLOSE_AFTER_MS = 30_000;
const LOAD = {};

describe('PLUGINLOAD-32: how often a plugin may be stopped in one game', () => {
    it('PLUGINLOAD-32: the first stop leaves it a restart, the second leaves it off, and no other plugin', () => {
        const stops = new EngineStops(CLOSE_AFTER_MS);
        expect(stops.note('a', LOAD, 0)).toBe(false);
        expect(stops.staysOff('a', 1)).toBe(false);
        expect(stops.note('a', LOAD, 2)).toBe(true);
        for (let now = 0; now < 50 * CLOSE_AFTER_MS; now += 1000)
            expect(stops.staysOff('a', now)).toBe(true);
        expect(stops.staysOff('b', 3)).toBe(false);
    });

    it('PLUGINLOAD-32: a stop is remembered for as long as its game is read, however long after the next comes', () => {
        const stops = new EngineStops(CLOSE_AFTER_MS);
        stops.beingRead('a');
        stops.note('a', LOAD, 0);
        expect(stops.staysOff('a', 100 * CLOSE_AFTER_MS)).toBe(false);
        expect(stops.note('a', LOAD, 200 * CLOSE_AFTER_MS)).toBe(true);
        expect(stops.staysOff('a', 300 * CLOSE_AFTER_MS)).toBe(true);
    });

    it('PLUGINLOAD-32: the next game starts anew, whether the last was read or only asked for', () => {
        const read = new EngineStops(CLOSE_AFTER_MS);
        read.beingRead('a');
        read.note('a', LOAD, 0);
        read.note('a', LOAD, 1);
        read.readingEnded('a');
        expect(read.staysOff('a', 2)).toBe(false);
        const neverRead = new EngineStops(CLOSE_AFTER_MS);
        neverRead.note('a', LOAD, 0);
        neverRead.note('a', LOAD, 1);
        /* a try that made no session ends no game */
        neverRead.readingEnded('a');
        expect(neverRead.staysOff('a', 2)).toBe(true);
        expect(neverRead.staysOff('a', 2 + CLOSE_AFTER_MS)).toBe(false);
        const wrapped = new EngineStops(CLOSE_AFTER_MS);
        wrapped.note('a', LOAD, 0);
        wrapped.note('a', LOAD, 1);
        wrapped.gameOver('a');
        expect(wrapped.staysOff('a', 2)).toBe(false);
    });

    it('PLUGINLOAD-32: another version of the plugin owes nothing, and the same one loaded again still does', () => {
        const stops = new EngineStops(CLOSE_AFTER_MS);
        stops.beingRead('a');
        stops.note('a', LOAD, 0);
        stops.note('a', LOAD, 1);
        stops.reloaded(new Set([LOAD, {}]));
        expect(stops.staysOff('a', 2)).toBe(true);
        stops.reloaded(new Set([{}]));
        expect(stops.staysOff('a', 3)).toBe(false);
        /* the game goes on: two stops of the new version leave it off for as long */
        stops.note('a', LOAD, 4);
        stops.note('a', LOAD, 5);
        expect(stops.staysOff('a', 5 + CLOSE_AFTER_MS)).toBe(true);
    });
});
