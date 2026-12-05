import fs from 'node:fs';
import type { GameState } from '@gameslate/sdk';
import type { GamePlugin } from '@gameslate/sources';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectAttach } from './direct-attach.js';

const plugin: GamePlugin = {
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: ['nothing-runs-this'],
    createSession: () => null,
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
        const direct = new DirectAttach(daemon, [plugin], { titleOf: () => 'G', log: () => {} });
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
});
