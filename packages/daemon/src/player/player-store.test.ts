import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameState } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

    it('NETWORK-24: pins already saved past the bounds are cut when read, not served whole', () => {
        const store = fresh();
        const manyGames = (value: unknown) =>
            Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`g${i}`, value]));
        fs.writeFileSync(path.join(dir, 'completed-pins.json'), JSON.stringify(manyGames(['k'])));
        fs.writeFileSync(
            path.join(dir, 'custom-pins.json'),
            JSON.stringify(
                manyGames([
                    {
                        id: 'a',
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
        expect(Object.keys(reread.completedPins).length).toBeLessThan(300);
        expect(Object.keys(reread.customPins).length).toBeLessThan(300);
        expect(Object.keys(store.completedPins)).toEqual([]);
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
