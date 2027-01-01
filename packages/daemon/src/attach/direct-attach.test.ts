import fs from 'node:fs';
import { spawn } from 'node:child_process';
import type { GameState } from '@mabelguide/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { IMAGE_SHA1, KnownImageHashes } from '../testing/known-image-hashes.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener, settle } from '../testing/fake-opener.js';
import { DirectAttach } from './direct-attach.js';
import type * as Sources from '@mabelguide/sources';
import type * as neverRead from './never-read.js';

/* these tests drive the Linux code paths (a fake or the real /proc): the barrel's currentOs is
 * pinned to Linux, so the daemon's own calls do; code inside sources that reads os/current
 * directly is passed its OS where a test needs one */
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor('linux') };
});

/* these tests start node itself as a stand-in game: Mabel's own Node (refused by identity,
 * SETTINGS-104) is not this one here; never-read-self.test.ts holds that refusal */
vi.mock('./never-read.js', async importOriginal => ({
    ...(await importOriginal<typeof neverRead>()),
    ownNodePath: () => '',
}));

const plugin: PinnedSource = {
    gameId: 'g',
    pluginId: 'p',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: ['nothing-runs-this'],
    createSession: () => null,
    pins: new Map(),
};
const host = {
    opener: new FakeOpener(),
    titleOf: () => 'G',
    log: () => {},
    hashes: new KnownImageHashes(),
    steamLibraries: () => [],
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
    it('backs off while attaching keeps failing, instead of rescanning every 1.5 s', async () => {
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
            await settle();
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

/* A process's executable: what REPORTS-29 bounds. Command lines and an emulator's game image
 * are read too, and aren't the symbol tables it is about. */
const EXECUTABLE = /^\/proc\/\d+\/exe$/;

/* Bytes read through each file descriptor, by the path it was opened from, in call order. */
function bytesReadByPath(
    opens: {
        mock: {
            calls: unknown[][];
            results: { type: string; value: unknown }[];
            invocationCallOrder: number[];
        };
    },
    reads: {
        mock: {
            calls: unknown[][];
            results: { type: string; value: unknown }[];
            invocationCallOrder: number[];
        };
    },
): Map<string, number> {
    const events = [
        ...opens.mock.invocationCallOrder.map((order, i) => ({ order, kind: 'open' as const, i })),
        ...reads.mock.invocationCallOrder.map((order, i) => ({ order, kind: 'read' as const, i })),
    ].sort((a, b) => a.order - b.order);
    const pathOfFd = new Map<unknown, string>();
    const bytes = new Map<string, number>();
    for (const e of events) {
        if (e.kind === 'open') {
            pathOfFd.set(opens.mock.results[e.i]?.value, String(opens.mock.calls[e.i]?.[0]));
            continue;
        }
        const fd = reads.mock.calls[e.i]?.[0];
        const file = pathOfFd.get(fd);
        if (file === undefined) throw new Error(`a read of fd ${String(fd)}, opened unseen`);
        const result = reads.mock.results[e.i];
        /* a read that threw read nothing */
        if (result?.type === 'throw') continue;
        if (typeof result?.value !== 'number') throw new Error(`a read of ${file} gave no count`);
        bytes.set(file, (bytes.get(file) ?? 0) + result.value);
    }
    return bytes;
}

/* 2026-12-19 (f57f2d35): the scan, every 1.2 s on the daemon's event loop, parsed each process's
 * whole symbol tables (node's take about 0.35 s), so with a few node processes running it held
 * the loop for seconds and pages and /healthz stalled. Counted in bytes, not time: a loaded
 * check can make any scan slow (testing.md, "Time under load"). */
describe('DirectAttach.pollTick over this machine', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    /* node processes started for the test: room, not a budget */
    it(
        'REPORTS-29: reads build ids alone from each executable, never a symbol table',
        { timeout: 60_000 },
        async () => {
            const children = [0, 1, 2].map(() =>
                spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']),
            );
            try {
                await Promise.all(
                    children.map(c => new Promise(resolve => c.once('spawn', resolve))),
                );
                /* a native game's build id no process has: every executable's id is read */
                const unmatched = 'ff'.repeat(20);
                const native: PinnedSource = {
                    ...plugin,
                    supportedBuildIds: new Map([[unmatched, { region: 'x' }]]),
                    pins: new Map([[unmatched, { kind: 'image', sha1s: [IMAGE_SHA1] }]]),
                };
                const daemon = {
                    activeGame: () => null,
                    hasUnintroducedWrapper: () => false,
                    hasIpcBridge: () => false,
                    launchWrappers: () => [],
                    reportUnsupported: () => {},
                };
                const opens = vi.spyOn(fs, 'openSync');
                const reads = vi.spyOn(fs, 'readSync');
                const wholeFiles = vi.spyOn(fs, 'readFileSync');
                new DirectAttach(daemon, [native], host).pollTick();
                const bytes = bytesReadByPath(opens, reads);
                for (const child of children) {
                    expect(bytes.get(`/proc/${child.pid}/exe`)).toBeGreaterThan(0);
                }
                /* node's symbol tables are megabytes; its header, section table and notes kilobytes */
                const overBudget = [...bytes].filter(
                    ([file, n]) => EXECUTABLE.test(file) && n > 64 * 1024,
                );
                expect(overBudget).toEqual([]);
                /* nor read whole, past the counted reads */
                const wholeReads = wholeFiles.mock.calls
                    .map(([file]) => String(file))
                    .filter(file => EXECUTABLE.test(file));
                expect(wholeReads).toEqual([]);
            } finally {
                for (const child of children) child.kill();
            }
        },
    );
});
