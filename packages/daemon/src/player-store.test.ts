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

    it('writes owner-only files', () => {
        fresh().setCustomPins({});
        expect(fs.statSync(path.join(dir, 'custom-pins.json')).mode & 0o777).toBe(0o600);
    });

    it('throttles last-session writes unless forced', () => {
        vi.useFakeTimers();
        const store = fresh();
        store.recordSession('g', plugin, state, true);
        store.recordSession('g', plugin, { ...state, locationId: 'woods' });
        expect(store.lastSession?.state.locationId).toBe('woods');
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
        vi.advanceTimersByTime(3001);
        store.recordSession('g', plugin, { ...state, locationId: 'woods' });
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('woods');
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
        store.recordSession('g', plugin, state, true);
        store.recordSession('g', plugin, { ...state, locationId: 'woods' });
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
    });

    /* the monotonic clock is near 0 as the daemon starts: the first record isn't throttled */
    it('writes the first session unforced, just after start', () => {
        vi.spyOn(performance, 'now').mockReturnValue(1);
        const store = fresh();
        store.recordSession('g', plugin, state);
        expect(new PlayerStore(dir).lastSession?.state.locationId).toBe('town');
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
