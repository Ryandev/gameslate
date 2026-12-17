import fs from 'node:fs';
import type { GameState } from '@gameslate/sdk';
import type { PinnedSource } from './build-pins.js';
import { ImageHashes } from './image-hashes.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectAttach } from './direct-attach.js';

const plugin: PinnedSource = {
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: ['nothing-runs-this'],
    createSession: () => null,
    pins: new Map(),
};
const host = {
    titleOf: () => 'G',
    log: () => {},
    hashes: new ImageHashes({ file: null, log: () => {} }),
};

/* a wrapper's state the daemon would like to fill in (no npcs) */
const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [],
};

describe('DirectAttach.enrich', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /* Regression: on the PC, a wrapper-launched Doom (which the daemon may not read) made it
     * rescan /proc and re-parse dsda-doom's symbols every 1.5 s, ~7% of a core. */
    it('backs off while attaching keeps failing, instead of rescanning every 1.5 s', () => {
        vi.useFakeTimers({ now: 1_000_000 });
        /* an empty /proc: each scan is counted and costs nothing */
        const scans = vi.spyOn(fs, 'readdirSync').mockReturnValue([]);
        const daemon = {
            activeGame: () => 'g',
            hasUnintroducedWrapper: () => false,
            hasIpcBridge: () => true,
            launchWrappers: () => [],
            reportUnsupported: () => {},
        };
        const direct = new DirectAttach(daemon, [plugin], host);
        const procScans = () => scans.mock.calls.filter(([p]) => p === '/proc').length;
        /* ten minutes of wrapper messages, five a second */
        for (let i = 0; i < 10 * 60 * 5; i++) {
            direct.enrich('g', state);
            vi.advanceTimersByTime(200);
        }
        /* 1.5 s doubling to 60 s: 1.5+3+6+12+24+48 s, then once a minute */
        expect(procScans()).toBeLessThanOrEqual(16);
        expect(procScans()).toBeGreaterThan(5);
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): kept by Date.now, /proc
     * was scanned again a moment after the last scan. Here the wall clock moves 10 s a reading
     * and the monotonic one a millisecond. */
    it('spaces its scans on a clock the wall clock stepping does not move', () => {
        const scans = vi.spyOn(fs, 'readdirSync').mockReturnValue([]);
        let wall = Date.now();
        let monotonic = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        const daemon = {
            activeGame: () => null,
            hasUnintroducedWrapper: () => false,
            hasIpcBridge: () => false,
            launchWrappers: () => [],
            reportUnsupported: () => {},
        };
        const direct = new DirectAttach(daemon, [plugin], host);
        const procScans = () => scans.mock.calls.filter(([p]) => p === '/proc').length;
        direct.pollTick();
        direct.pollTick();
        expect(procScans()).toBe(1);
        monotonic += 1500;
        direct.pollTick();
        expect(procScans()).toBe(2);
    });

    it('spaces its enrich scans on a clock the wall clock stepping does not move', () => {
        const scans = vi.spyOn(fs, 'readdirSync').mockReturnValue([]);
        let wall = Date.now();
        let monotonic = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        const daemon = {
            activeGame: () => 'g',
            hasUnintroducedWrapper: () => false,
            hasIpcBridge: () => true,
            launchWrappers: () => [],
            reportUnsupported: () => {},
        };
        const direct = new DirectAttach(daemon, [plugin], host);
        const procScans = () => scans.mock.calls.filter(([p]) => p === '/proc').length;
        direct.enrich('g', state);
        direct.enrich('g', state);
        expect(procScans()).toBe(1);
    });

    /* the plugin's own list decides it: a wrapper state with its actors but no owls still needs
     * the direct read (enrich-bridge-state.test.ts covers the filling) */
    it.each([
        ['lists a flag set the wrapper omits', { flagSets: ['owls'] }, 1],
        ['lists a prefix the wrapper sends nothing under', { flagSetPrefixes: ['chests:'] }, 1],
        ['lists nothing', undefined, 0],
    ])('looks for the game to read when its plugin %s', (_what, wrapperMayOmit, wanted) => {
        const scans = vi.spyOn(fs, 'readdirSync').mockReturnValue([]);
        const daemon = {
            activeGame: () => 'g',
            hasUnintroducedWrapper: () => false,
            hasIpcBridge: () => true,
            launchWrappers: () => [],
            reportUnsupported: () => {},
        };
        const mm = { ...plugin, ...(wrapperMayOmit ? { wrapperMayOmit } : {}) };
        const direct = new DirectAttach(daemon, [mm], host);
        const complete = { ...state, npcs: [], flagSets: { gs: [0] } };
        expect(direct.enrich('g', complete)).toBe(complete);
        expect(scans.mock.calls.filter(([p]) => p === '/proc')).toHaveLength(wanted);
    });
});
