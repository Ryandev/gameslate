import createDebug from 'debug';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import type { IpcMessage } from '../config/boundaries.js';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { WrappedGame, WrapperProblems } from './launch-wrapper.js';
import { UnclaimedConsoles } from './unclaimed-console.js';
import type * as Sources from '@mabelguide/sources';
import type * as ProcessMatch from './process-match.js';

/*
 * What the app is sent while an emulator's RAM is searched for (WINMEM-20, #1146): the launch
 * wrapper's link to the daemon, which the app turns into its banner. The process table and the
 * matcher are faked; the search itself (MemorySearches over a fake process's memory, on a clock
 * the test moves) and the wrapper's walk and open are the real ones.
 */

const table = vi.hoisted(() => ({
    needle: Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff),
    start: 0x100000n,
    now: 0,
    /* whether the emulator's memory refuses a read right now (a region freed as the game starts) */
    refusing: false,
    searches: null as unknown as Sources.MemorySearches,
}));

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    table.searches = new actual.MemorySearches(() => table.now);
    const bytes = new Uint8Array(4096);
    bytes.set(table.needle, 64);
    const { start } = table;
    const mem: Sources.ProcessMemory = {
        regions: () => [{ start, end: start + BigInt(bytes.length) }],
        read: (at, length) =>
            table.refusing ? null : bytes.subarray(Number(at - start), Number(at - start) + length),
    };
    const processes = {
        listPids: () => [11],
        parentPid: () => 1,
        openMemory: () => ({ read: () => null, close: () => {} }),
        exePath: () => '/emulator',
        isRunning: () => true,
        stat: () => ({ ppid: 1, startTime: '1' }),
    };
    return {
        ...actual,
        currentOs: () => actual.osFor('linux'),
        processesOf: () => processes,
        /* the console's search as a platform makes it: asked again at every try until it answers */
        openPluginSession: () => {
            const hits = table.searches.hits('game', () =>
                actual.memoryJob(mem, mem.regions(), table.needle),
            );
            if (hits === 'pending' || hits.length === 0) return null;
            return { poll: () => null, gone: () => false, close: () => {} };
        },
    };
});

vi.mock('./process-match.js', async importOriginal => ({
    ...(await importOriginal<typeof ProcessMatch>()),
    matchPluginForPid: () => ({
        kind: 'matched',
        match: { plugin: { gameId: 'final-fantasy-vii' } as PinnedSource },
    }),
    buildIdOf: () => 'abc',
}));

const lines: string[] = [];
const savedLog = createDebug.log;
const finishedSearches = () =>
    lines.filter(l => l.includes(' hits in ') || l.includes(': failed in ')).length;

function wrapped() {
    const sent: IpcMessage[] = [];
    const link = { send: (m: IpcMessage) => (sent.push(m), true) };
    const game = new WrappedGame(
        {
            plugins: [],
            providers: new Map(),
            hashes: new ImageHashes({ file: null, log: () => {} }),
            problems: new WrapperProblems(),
            opener: new FakeOpener(),
            gate: { refused: () => false, titleOf: id => id },
        },
        link as never,
    );
    /* one try of the wrapper's timer: starts a search, waits for it to end, looks again inside the
     * time before it is tried afresh, then lets that time pass */
    const attempt = async () => {
        const before = finishedSearches();
        await game.tick(1);
        await vi.waitFor(() => expect(finishedSearches()).toBeGreaterThan(before), {
            timeout: 5000,
        });
        await game.tick(1);
        table.now += 5000;
    };
    return { sent, attempt, types: () => sent.map(m => m.type) };
}

describe("the wrapper while the console's RAM is searched for (WINMEM-20, #1146)", () => {
    beforeEach(() => {
        lines.length = 0;
        table.now = 0;
        table.refusing = false;
        table.searches.forget('game');
        createDebug.enable('mabel:sources:ram-search');
        createDebug.log = (...args: unknown[]) => lines.push(args.join(' '));
        vi.spyOn(UnclaimedConsoles.prototype, 'check').mockImplementation(() => {});
    });
    afterEach(() => {
        createDebug.log = savedLog;
        createDebug.disable();
        vi.restoreAllMocks();
    });

    it('WINMEM-20: a first search that fails and a second that finds the game leave no banner: nothing is sent but that the game is read', async () => {
        const { sent, attempt, types } = wrapped();
        table.refusing = true;
        await attempt();
        table.refusing = false;
        await attempt();
        expect(types()).toEqual(['bridge:reading']);
        expect(sent.some(m => JSON.stringify(m).includes('0x'))).toBe(false);
    });

    it('WINMEM-20: a search that keeps failing is said once, in plain words, with its address only in the log', async () => {
        const { sent, attempt } = wrapped();
        table.refusing = true;
        for (let n = 0; n < 5; n++) await attempt();
        const said = sent.filter(m => m.type === 'bridge:unsupported');
        expect(said).toEqual([
            {
                type: 'bridge:unsupported',
                detail: "final-fantasy-vii: the emulator's memory couldn't be read",
            },
        ]);
        expect(
            lines.some(l => /failed in .*could not read the emulator's memory at 0x/.test(l)),
        ).toBe(true);
    });
});
