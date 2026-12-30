import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameState } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PIN_LIMITS } from './pin-store.js';
import { PlayerStore } from './player-store.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'town',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

const plugin = { id: 'p', version: '1.0.0' };

let dir = '';
const fresh = () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
    return new PlayerStore(dir);
};

describe('PlayerStore', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('starts empty and keeps pins across restarts', () => {
        const store = fresh();
        expect(store.completedPins).toEqual({});
        store.setCompletedPins({ g: ['town:chest'] });
        expect(new PlayerStore(dir).completedPins).toEqual({ g: ['town:chest'] });
    });

    it("NETWORK-41: a game's list over the per-game limit is cut with a copy of the file kept beside it", () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        fresh();
        const text = JSON.stringify({ g: Array.from({ length: 2600 }, (_, i) => `k${i}`) });
        fs.writeFileSync(path.join(dir, 'completed-pins.json'), text);
        const reread = new PlayerStore(dir);
        expect(reread.completedPins.g).toHaveLength(2500);
        expect(reread.completedPins.g?.[0]).toBe('k100');
        expect(fs.readFileSync(path.join(dir, 'completed-pins.json.over-cap'), 'utf8')).toBe(text);
        expect(warn.mock.calls.flat().join('\n')).toContain('over-cap');
    });

    it("NETWORK-41: a game's notes over 500 are cut to the newest 500 with a copy kept, and exactly 500 stay whole", () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        fresh();
        const note = (i: number) => ({
            id: `n${i}`,
            locationId: 'town',
            layerId: 'l0',
            u: 0.5,
            v: 0.5,
            world: [0, 0, 0],
            label: 'Note',
            createdAt: 0,
        });
        const file = path.join(dir, 'custom-pins.json');
        const exact = JSON.stringify({ g: Array.from({ length: 500 }, (_, i) => note(i)) });
        fs.writeFileSync(file, exact);
        expect(new PlayerStore(dir).customPins.g).toHaveLength(500);
        expect(fs.existsSync(`${file}.over-cap`)).toBe(false);
        const over = JSON.stringify({ g: Array.from({ length: 501 }, (_, i) => note(i)) });
        fs.writeFileSync(file, over);
        const cut = new PlayerStore(dir).customPins.g ?? [];
        expect(cut).toHaveLength(500);
        expect(cut[0]?.id).toBe('n1');
        expect(fs.readFileSync(`${file}.over-cap`, 'utf8')).toBe(over);
    });

    it('NETWORK-40: a file holding an empty list for a game is read without making an .over-cap copy', () => {
        fresh();
        const file = path.join(dir, 'completed-pins.json');
        fs.writeFileSync(file, JSON.stringify({ a: ['k1'], g: [] }));
        const reread = new PlayerStore(dir);
        expect(reread.completedPins).toEqual({ a: ['k1'] });
        expect(fs.existsSync(`${file}.over-cap`)).toBe(false);
    });

    it('NETWORK-40: marks a write left exactly at the limit come back whole after a restart, with no copy beside the file', () => {
        const store = fresh();
        const limit = PIN_LIMITS.completedChars;
        const records: Record<string, string[]> = {};
        for (let g = 0; g < 80; g++) {
            records[`g${g}`.padEnd(80, 'x')] = Array.from({ length: 100 }, (_, i) =>
                `${g}-${i}`.padEnd(150, 'k'),
            );
        }
        /* lengthen keys until the compact JSON is exactly the limit */
        let missing = limit - JSON.stringify(records).length;
        for (const keys of Object.values(records)) {
            for (let i = 0; i < keys.length && missing > 0; i++) {
                const add = Math.min(10, missing);
                keys[i] = (keys[i] ?? '') + 'z'.repeat(add);
                missing -= add;
            }
        }
        expect(JSON.stringify(records).length).toBe(limit);
        store.setCompletedPins(records);
        const reread = new PlayerStore(dir);
        expect(reread.completedPins).toEqual(records);
        expect(fs.existsSync(path.join(dir, 'completed-pins.json.over-cap'))).toBe(false);
    });

    it('NETWORK-25: pins already saved past the bounds are cut when read, newest kept, the original kept beside the file and said', () => {
        const store = fresh();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const manyGames = (value: (i: number) => unknown) =>
            Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`g${i}`, value(i)]));
        const completedText = JSON.stringify(manyGames(i => [`k${i}`]));
        fs.writeFileSync(path.join(dir, 'completed-pins.json'), completedText);
        fs.writeFileSync(
            path.join(dir, 'custom-pins.json'),
            JSON.stringify(
                manyGames(i => [
                    {
                        id: `a${i}`,
                        locationId: 'l',
                        layerId: 'y',
                        u: 0,
                        v: 0,
                        world: [0, 0, 0],
                        label: 'n',
                        createdAt: 0,
                    },
                ]),
            ),
        );
        const reread = new PlayerStore(dir);
        const games = Object.keys(reread.completedPins);
        expect(games.length).toBeLessThan(300);
        expect(games.at(-1)).toBe('g299');
        expect(Object.keys(reread.customPins).at(-1)).toBe('g299');
        expect(Object.keys(store.completedPins)).toEqual([]);
        /* nothing is lost without a trace */
        expect(fs.readFileSync(path.join(dir, 'completed-pins.json.over-cap'), 'utf8')).toBe(
            completedText,
        );
        expect(fs.existsSync(path.join(dir, 'custom-pins.json.over-cap'))).toBe(true);
        expect(warn.mock.calls.flat().join('\n')).toContain('over-cap');
        /* a file within the bounds is left alone: no copy */
        fs.rmSync(path.join(dir, 'completed-pins.json.over-cap'));
        fs.writeFileSync(path.join(dir, 'completed-pins.json'), '{"g":["k"]}');
        new PlayerStore(dir);
        expect(fs.existsSync(path.join(dir, 'completed-pins.json.over-cap'))).toBe(false);
    });

    it('NETWORK-28: a second cut of a different file is kept too, the same one is not kept twice', () => {
        fresh();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const over = (tag: string) =>
            JSON.stringify(
                Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${tag}${i}`, ['k']])),
            );
        const file = path.join(dir, 'completed-pins.json');
        fs.writeFileSync(file, over('a'));
        new PlayerStore(dir);
        new PlayerStore(dir);
        expect(fs.existsSync(`${file}.over-cap.1`)).toBe(false);
        fs.writeFileSync(file, over('b'));
        new PlayerStore(dir);
        expect(fs.readFileSync(`${file}.over-cap`, 'utf8')).toBe(over('a'));
        expect(fs.readFileSync(`${file}.over-cap.1`, 'utf8')).toBe(over('b'));
    });

    it.each(['completed-pins.json', 'custom-pins.json'])(
        'NETWORK-29: a %s that cannot be parsed is kept beside itself before a save writes over it',
        name => {
            fresh();
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const file = path.join(dir, name);
            fs.writeFileSync(file, '{"g":["a",');
            const store = new PlayerStore(dir);
            expect(store.completedPins).toEqual({});
            expect(store.customPins).toEqual({});
            expect(fs.readFileSync(`${file}.unreadable`, 'utf8')).toBe('{"g":["a",');
            expect(warn.mock.calls.flat().join('\n')).toContain('.unreadable');
            /* the same bytes are not kept twice; a different file goes to .1 */
            new PlayerStore(dir);
            expect(fs.existsSync(`${file}.unreadable.1`)).toBe(false);
            fs.writeFileSync(file, '[1]');
            new PlayerStore(dir);
            expect(fs.readFileSync(`${file}.unreadable`, 'utf8')).toBe('{"g":["a",');
            expect(fs.readFileSync(`${file}.unreadable.1`, 'utf8')).toBe('[1]');
        },
    );

    it('NETWORK-29: a first run, with no pins file, keeps nothing', () => {
        fresh();
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it('writes owner-only files', () => {
        fresh().setCustomPins({});
        expect(fs.statSync(path.join(dir, 'custom-pins.json')).mode & 0o777).toBe(0o600);
    });

    it('throttles last-session writes unless forced', () => {
        vi.useFakeTimers();
        const store = fresh();
        store.keepSession('g', plugin, state, true);
        store.keepSession('g', plugin, { ...state, locationId: 'woods' }, false);
        expect(store.lastSession?.state.locationId).toBe('woods');
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
        vi.advanceTimersByTime(3001);
        store.keepSession('g', plugin, { ...state, locationId: 'woods' }, false);
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('woods');
    });

    it('COOP-03: a saved session keeps no partners, in memory or on disk', () => {
        const store = fresh();
        const withPartner: GameState = { ...state, partners: [{ player: 2, locationId: 'woods' }] };
        store.keepSession('g', plugin, withPartner, true);
        expect(store.lastSession?.state.locationId).toBe(state.locationId);
        expect(store.lastSession?.state).not.toHaveProperty('partners');
        expect(new PlayerStore(dir).lastSession?.state).not.toHaveProperty('partners');
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): kept by Date.now, the
     * throttle let a write through a moment after the last. Here the wall clock moves 10 s a
     * reading and the monotonic one a millisecond. */
    it('throttles on a clock the wall clock stepping does not move', () => {
        let wall = Date.now();
        let monotonic = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        const store = fresh();
        store.keepSession('g', plugin, state, true);
        store.keepSession('g', plugin, { ...state, locationId: 'woods' }, false);
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
    });

    /* the monotonic clock is near 0 as the daemon starts: the first record isn't throttled */
    it('writes the first session unforced, just after start', () => {
        vi.spyOn(performance, 'now').mockReturnValue(1);
        const store = fresh();
        store.keepSession('g', plugin, state, false);
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
    });

    it('SHELL-28: a state before play neither replaces the session played nor forgets it', () => {
        const store = fresh();
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        store.keepSession('g', plugin, state, true);
        store.holdSession(true);
        store.holdSession(false);
        expect(store.lastSession?.state).toEqual(state);
        expect(new PlayerStore(dir).lastSession?.state).toEqual(state);
        expect(err).not.toHaveBeenCalled();
    });

    it('SHELL-28: play leaving writes the state played last, which the interval held back, only when forced', () => {
        vi.spyOn(performance, 'now').mockReturnValue(1000);
        const store = fresh();
        store.keepSession('g', plugin, state, true);
        store.keepSession('g', plugin, { ...state, locationId: 'woods' }, false);
        store.holdSession(false);
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
        store.holdSession(true);
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('woods');
    });

    it('SHELL-28: a last session an older daemon kept from the title is not the last played', () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
        const title: GameState = { ...state, phase: 'title', locationId: 'demo-level' };
        fs.writeFileSync(
            path.join(dir, 'last-session.json'),
            JSON.stringify({ gameId: 'g', plugin, state: title, updatedAt: 1 }),
        );
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(new PlayerStore(dir).lastSession).toBeNull();
        expect(warn).toHaveBeenCalledOnce();
        fs.writeFileSync(
            path.join(dir, 'last-session.json'),
            JSON.stringify({ gameId: 'g', plugin, state, updatedAt: 1 }),
        );
        expect(new PlayerStore(dir).lastSession?.state).toEqual(state);
    });

    it('a corrupt file starts that data empty (and says so)', () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
        fs.writeFileSync(path.join(dir, 'completed-pins.json'), '{oops');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(new PlayerStore(dir).completedPins).toEqual({});
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});
