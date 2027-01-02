import { Bytes, type GameState, type ProblemRecord } from '@mabelguide/sdk';
import { loadQuickJs, PluginSandbox, SANDBOX_LIMITS } from '@mabelguide/sdk/host';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeOpener, settle } from '../testing/fake-opener.js';
import type * as Sources from '@mabelguide/sources';
import type { IpcMessage } from '../config/boundaries.js';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { switchedOffSource } from '../testing/switched-off-source.js';
import { DirectAttach } from './direct-attach.js';
import { WrappedGame, WrapperProblems } from './launch-wrapper.js';
import { nextTryOf } from './next-try.js';
import type * as ProcessMatch from './process-match.js';

/*
 * REPORTS-53, 54 in the two readers that open a Linux process: the launch wrapper and the direct
 * attach. The process table is faked; the session is the one the core really opens. The other
 * three readers are held in their own test files.
 */

const table = vi.hoisted(
    (): { opened: number; closed: number; running: boolean; plugin: unknown } => ({
        opened: 0,
        closed: 0,
        running: true,
        plugin: null,
    }),
);

vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const processes = {
        listPids: () => [40],
        parentPid: () => null,
        isRunning: () => table.running,
        stat: () => ({ ppid: 1, startTime: '1' }),
        exePath: () => '/games/game',
        ownerUid: () => process.getuid?.() ?? 0,
        commandLine: () => ['game'],
        openMemory: (pid: number) => {
            table.opened++;
            return {
                pid,
                buildId: 'abc',
                moduleBase: 0n,
                read: () => new Bytes(new Uint8Array(1)),
                isValidRange: () => true,
                resolveSymbol: () => null,
                refreshMappings: () => {},
                close: () => void table.closed++,
            };
        },
    };
    const os = { ...actual.osFor('linux'), processes } as unknown as Sources.Os;
    return {
        ...actual,
        currentOs: () => os,
        processesOf: () => processes,
        openPluginSession: (
            plugin: Sources.GamePlugin,
            reader: Sources.MemoryReader,
            emulated?: Sources.ConsoleImage,
        ) => actual.openPluginSession(plugin, reader, emulated, os),
    };
});

vi.mock('./process-match.js', async importOriginal => ({
    ...(await importOriginal<typeof ProcessMatch>()),
    matchPluginForPid: () => ({ kind: 'matched', match: { plugin: table.plugin } }),
    buildIdOf: () => 'abc',
}));

const SOURCE: PinnedSource = {
    gameId: 'g',
    pluginId: 'p',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map([['abc', { region: 'any' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map(),
};
const STATE: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [],
    npcs: [],
};

beforeEach(() => {
    Object.assign(table, { opened: 0, closed: 0, running: true });
});

function wrapped(plugin: PinnedSource, problems = new WrapperProblems()) {
    table.plugin = plugin;
    const sent: IpcMessage[] = [];
    const link = { send: (m: IpcMessage) => sent.push(m) > 0 };
    problems.attach(link.send);
    const game = new WrappedGame(
        {
            plugins: [plugin],
            providers: new Map(),
            hashes: new ImageHashes({ file: null, log: () => {} }),
            problems,
            opener: new FakeOpener(),
            gate: { refused: () => false, titleOf: id => id },
        },
        link as never,
    );
    const ticks = async (n: number) => {
        for (let i = 0; i < n; i++) await game.tick(40);
    };
    /* the messages since the last call */
    const said = () => sent.splice(0).map(m => m.type);
    /* the waits that came with the stopped readings since the last call */
    const waits = () =>
        sent.splice(0).flatMap(m => (m.type === 'bridge:reading-stopped' ? [m.retryInMs] : []));
    return { game, ticks, said, waits };
}

/* the wrapper over the real sandbox, whose poll stalls (an endless loop) or works on past
 * its time when told */
async function realSandbox() {
    const control = { now: 'ok' as 'ok' | 'stall' | 'late', ms: 0 };
    const problems = new WrapperProblems();
    const lines: string[] = [];
    const description = {
        id: 'demo',
        packs: [],
        sources: [
            {
                gameId: 'g',
                stateSchemaVersion: 2,
                capabilities: [],
                supportedBuildIds: [['abc', { region: 'any' }]],
                executableHints: ['game'],
            },
        ],
    };
    const sandbox = new PluginSandbox(
        await loadQuickJs(),
        `globalThis.__gs = {
                describe: () => ${JSON.stringify(JSON.stringify(description))},
                createSession: () => true,
                poll: h => {
                    const how = __gsHost.resolveSymbol(h, 'how');
                    if (how === '1') for (;;) {}
                    if (how === '2') for (let i = 0; i < 300_000; i++);
                    return ${JSON.stringify(JSON.stringify(STATE))};
                },
                closeSession: () => {},
                views: () => '',
            };`,
        'demo',
        {
            log: line => lines.push(line),
            now: () => ++control.ms,
            onProblem: (problem, _said, call, goesOn) => {
                const record: ProblemRecord = {
                    source: 'plugin',
                    plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
                    problem,
                };
                problems.add(record);
                if (call === 'poll' && !goesOn) problems.readingFailed(record);
            },
        },
    );
    const [source] = sandbox.module(sandbox.describe()).sources;
    if (!source) throw new Error('no source');
    problems.askNextTryOf(record => nextTryOf([{ ...source, pluginId: 'demo' }], record));
    const stalls = (memory: GameMemory): GameMemory => ({
        ...memory,
        resolveSymbol: () => {
            if (control.now === 'ok') return 0n;
            if (control.now === 'late') control.ms += SANDBOX_LIMITS.pollMs;
            return control.now === 'stall' ? 1n : 2n;
        },
    });
    const { ticks, said, waits } = wrapped(
        {
            ...source,
            pluginId: 'p',
            createSession: memory => source.createSession(stalls(memory)),
            pins: new Map(),
        },
        problems,
    );
    const pollOnce = async (how: 'stall' | 'late') => {
        control.now = how;
        await ticks(1);
        control.now = 'ok';
    };
    return { control, lines, ticks, said, waits, pollOnce, sandbox };
}

describe('the launch wrapper, its plugin switched off', () => {
    it('REPORTS-53: opens a new session at once when a restart is allowed, on the program it holds', async () => {
        const off = switchedOffSource(SOURCE, STATE);
        const { ticks, said } = wrapped(off.plugin);
        await ticks(2);
        expect(said()).toEqual(['bridge:reading', 'bridge:state']);
        off.switchOff(0);
        await ticks(1);
        expect(said()).toEqual(['bridge:state']);
        expect(off.counts).toEqual({ opened: 2, closed: 1, polled: 2 });
        expect(table).toMatchObject({ opened: 1, closed: 0 });
    });

    it('REPORTS-54: with its restarts used up it sends, opens and polls nothing until one is allowed, then reads again', async () => {
        const off = switchedOffSource(SOURCE, STATE);
        const { ticks, said } = wrapped(off.plugin);
        await ticks(2);
        said();
        off.switchOff(60_000);
        await ticks(50);
        expect(said()).toEqual([]);
        expect(off.counts).toEqual({ opened: 1, closed: 0, polled: 1 });
        off.allow();
        await ticks(1);
        expect(said()).toEqual(['bridge:state']);
    });

    it('REPORTS-54: a game that exits while its plugin waits is said to have stopped, and its memory closed', async () => {
        const off = switchedOffSource(SOURCE, STATE);
        const { ticks, said } = wrapped(off.plugin);
        await ticks(2);
        said();
        off.switchOff(60_000);
        table.running = false;
        await ticks(1);
        expect(said()).toEqual(['bridge:stopped']);
        expect(table.closed).toBe(1);
    });

    it('REPORTS-54: a plugin switched off as it started is not opened again at every tick', async () => {
        const waiting = { ...SOURCE, switchedOff: () => ({ retryInMs: 1 }) };
        const { ticks, said } = wrapped(waiting);
        await ticks(10);
        expect(table.opened).toBe(0);
        expect(said()).toEqual([]);
    });

    it('REPORTS-53: an ordinary failed read keeps its session', async () => {
        const off = switchedOffSource(SOURCE, STATE);
        const { ticks, said } = wrapped(off.plugin);
        await ticks(2);
        said();
        off.failReads(true);
        await ticks(5);
        off.failReads(false);
        await ticks(1);
        expect(said()).toEqual(['bridge:state']);
        expect(off.counts).toMatchObject({ opened: 1, closed: 0 });
    });

    it('REPORTS-61: the first word of a stalled plugin is how long it waits, never that it is tried at once', async () => {
        const { ticks, waits, pollOnce, sandbox } = await realSandbox();
        await ticks(2);
        /* the first stall restarts at once and is told to nobody (REPORTS-64) */
        await pollOnce('stall');
        await ticks(1);
        expect(waits()).toEqual([]);
        await pollOnce('stall');
        const told = waits();
        expect(told).toHaveLength(1);
        expect(told[0]).toBeGreaterThan(20_000);
        expect(told[0]).toBeLessThanOrEqual(30_000);
        sandbox.dispose();
    });

    /* the whole way, as it happened on the PC: the real sandbox, a poll that stalls, or one that
     * only works past its time */
    it.each(['stall', 'late'] as const)(
        'REPORTS-53, 54, 64: with the real sandbox, a poll that ends in %s is read on at once with no line, and the next puts it up until the wait is over',
        async how => {
            const { control, lines, ticks, said, pollOnce, sandbox } = await realSandbox();
            await ticks(2);
            expect(said()).toEqual(['bridge:reading', 'bridge:state']);
            await pollOnce(how);
            expect(said()).toEqual(['bridge:problem']);
            await ticks(1);
            expect(said()).toEqual(['bridge:state']);
            await pollOnce(how);
            /* the same problem is not sent twice; the line is */
            expect(said()).toEqual(['bridge:reading-stopped']);
            const logged = lines.length;
            await ticks(50);
            expect(said()).toEqual([]);
            expect(lines).toHaveLength(logged);
            control.ms += 30_000;
            await ticks(1);
            expect(said()).toEqual(['bridge:state']);
            sandbox.dispose();
        },
    );
});

function directOn(plugin: PinnedSource): DirectAttach {
    table.plugin = plugin;
    const direct = new DirectAttach(
        {
            activeGame: () => 'g',
            hasIpcBridge: () => true,
            hasUnintroducedWrapper: () => false,
            launchWrappers: () => [{ pid: 20, startTime: '200' }],
            reportUnsupported: () => {},
        },
        [plugin],
        {
            opener: new FakeOpener(),
            titleOf: id => id,
            log: () => {},
            hashes: new ImageHashes({ file: null, log: () => {} }),
            steamLibraries: () => [],
        },
        pid =>
            pid === 40
                ? { ppid: 20, startTime: '400' }
                : pid === 20
                  ? { ppid: 1, startTime: '200' }
                  : null,
    );
    /* asked again at once: the rest after a read isn't what is tested here (REPORTS-66) */
    vi.spyOn(direct.pace, 'restMs').mockReturnValue(0);
    return direct;
}

describe('the direct attach, its plugin switched off', () => {
    it("REPORTS-54: does not open a game's memory while its plugin may not restart", () => {
        const waiting = { ...SOURCE, switchedOff: () => ({ retryInMs: 1 }) };
        const { npcs: _npcs, ...omitted } = STATE;
        directOn({ ...waiting, wrapperMayOmit: {} }).enrich('g', omitted);
        expect(table.opened).toBe(0);
    });

    it("REPORTS-53, 54: fills the wrapper's state again once a restart is allowed", async () => {
        const off = switchedOffSource({ ...SOURCE, wrapperMayOmit: {} }, STATE);
        const direct = directOn(off.plugin);
        const { npcs: _npcs, ...omitted } = STATE;
        /* the first state starts the attach (the plugin is opened first), the next is filled */
        const filled = async () => {
            direct.enrich('g', omitted);
            await settle();
            return direct.enrich('g', omitted).npcs !== undefined;
        };
        expect(await filled()).toBe(true);
        off.switchOff(60_000);
        expect([await filled(), await filled()]).toEqual([false, false]);
        expect(off.counts).toMatchObject({ opened: 1, polled: 1 });
        off.allow();
        expect(await filled()).toBe(true);
        expect(table).toMatchObject({ opened: 1, closed: 0 });
    });
});
