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

    it('a corrupt file starts that data empty (and says so)', () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
        fs.writeFileSync(path.join(dir, 'completed-pins.json'), '{oops');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(new PlayerStore(dir).completedPins).toEqual({});
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});
