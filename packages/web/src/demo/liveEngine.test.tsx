import type { GameState, ServerWsMessage } from '@mabelguide/sdk';
import { loadQuickJs } from '@mabelguide/sdk/host';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { engineBridge } from './engineBridge.js';
import { engineMemoryOf } from './engineAccess.js';
import { createDemoLine } from './demoLine.js';
import { liveEngineTransport } from './liveEngineTransport.js';
import type { LiveRun } from './liveRunner.js';
import { createLiveStarter } from './liveStarter.js';

afterEach(() => {
    engineBridge.publish(null);
    engineBridge.setStatus({ state: 'recorded' });
    vi.useRealTimers();
});

const info = {
    wasmSha256: 'a'.repeat(64),
    jsSha256: 'b'.repeat(64),
    sourceOffer: 'engine/source/',
    symbols: { players: 64 },
};

function engineWindow(module: unknown): Window {
    const win = { Module: module };
    return win as unknown as Window;
}

describe('the engine as the page reaches it', () => {
    it("DEMO-23: its memory and the function index it reports become the plugin's memory", () => {
        const heap = new Uint8Array(128).map((_, i) => i);
        const win = engineWindow({ HEAPU8: heap, _gs_mobj_thinker: () => 7 });
        const memory = engineMemoryOf({ window: win, info });
        expect(memory?.resolveSymbol('P_MobjThinker')).toBe(7n);
        expect(memory?.resolveSymbol('players')).toBe(64n);
        expect([...(memory?.read(4n, 2) ?? [])]).toEqual([4, 5]);
    });

    it('DEMO-23: an engine that has not started (no Module, no memory, no function) has no memory yet', () => {
        expect(engineMemoryOf({ window: engineWindow(undefined), info })).toBeNull();
        expect(engineMemoryOf({ window: engineWindow({}), info })).toBeNull();
        const noIndex = engineWindow({ HEAPU8: new Uint8Array(8), _gs_mobj_thinker: () => 0 });
        expect(engineMemoryOf({ window: noIndex, info })).toBeNull();
    });
});

const hello = { type: 'hello', sessionId: 's', seq: 1 };
const full = {
    type: 'state:full',
    sessionId: 's',
    seq: 2,
    gameId: 'doom',
    state: { phase: 'title' },
};
const views = { type: 'pack:views', gameId: 'doom', views: { facts: ['a'] } };
/* a snapshot recorded from a daemon that says whether its run had reached play */
const recordedPlayed = [hello, { ...full, played: true }, views] as unknown as ServerWsMessage[];
const recorded = [hello, full, views] as unknown as ServerWsMessage[];

function run(
    readings: Array<{ state: unknown; views: unknown } | null | Error>,
    problems: Array<string | null> = [],
): LiveRun {
    let i = 0;
    let p = 0;
    return {
        poll: () => {
            const next = readings[i++] ?? null;
            if (next instanceof Error) throw next;
            return next as ReturnType<LiveRun['poll']>;
        },
        takeProblem: () => problems[p++] ?? null,
        dispose: () => undefined,
    };
}

const collect = (transport: ReturnType<ReturnType<typeof liveEngineTransport>>) => {
    const seen: Array<Record<string, unknown>> = [];
    transport.onmessage = ev => seen.push(JSON.parse(String(ev.data)) as Record<string, unknown>);
    return seen;
};
const at = (health: number, x = 0): GameState =>
    ({
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'e1m1',
        position: { x, y: 0, z: 0, headingDeg: 45, roomId: 1 },
        inventory: [],
        objectives: {},
        flags: {},
        counters: { health },
    }) as unknown as GameState;

describe('the live line of a page with an engine', () => {
    it("DEMO-23: the recording first, then the plugin's first reading as a whole state and the rest as patches of what changed, with rising seq; views only when they change", async () => {
        vi.useFakeTimers();
        const reading = (state: GameState, facts: string[]) => ({
            state,
            views: { facts, statusStrip: null, timelines: [] },
        });
        const r = run([
            reading(at(100), ['x']),
            reading(at(90), ['x']),
            null,
            reading(at(90), ['x']),
            reading(at(80, 5), ['y']),
        ]);
        const transport = liveEngineTransport(recorded, () => r)();
        const seen = collect(transport);
        await vi.advanceTimersByTimeAsync(0);
        expect(seen.map(m => m.type)).toEqual(['hello', 'state:full', 'pack:views']);
        await vi.advanceTimersByTimeAsync(1300);
        const live = seen.filter(m => m.type === 'state:full' || m.type === 'state:patch');
        expect(live.map(m => m.type)).toEqual([
            'state:full',
            'state:full',
            'state:patch',
            'state:patch',
        ]);
        /* the second reading, one that only changed the counters (a live change), and a repeat
         * that changed nothing and so sent nothing */
        expect(live.slice(1).map(m => m.seq)).toEqual([3, 4, 5]);
        expect(live[3]).toMatchObject({ baseSeq: 4, patch: { counters: { health: 80 } } });
        /* the views changed once from the recording's, and once again ('y'), not each reading */
        expect(seen.filter(m => m.type === 'pack:views')).toHaveLength(3);
        transport.close();
    });

    it("DEMO-52: the line says each place the live reading is in when it changes (the first reading's too), not the recording's and not a repeat", async () => {
        vi.useFakeTimers();
        const line = createDemoLine();
        const entered: string[] = [];
        line.onEnter(place => entered.push(place));
        const other = { ...at(100), locationId: 'e1m5' };
        const r = run([
            { state: at(100), views: null },
            { state: at(90), views: null },
            { state: other, views: null },
            { state: at(100), views: null },
        ]);
        const transport = liveEngineTransport(recorded, () => r, line)();
        collect(transport);
        await vi.advanceTimersByTimeAsync(0);
        expect(entered).toEqual([]);
        await vi.advanceTimersByTimeAsync(1300);
        expect(entered).toEqual(['e1m1', 'e1m5', 'e1m1']);
        transport.close();
    });

    it('DEMO-23: a reading in another place is a whole state again, not a patch', async () => {
        vi.useFakeTimers();
        const other = { ...at(100), locationId: 'e1m2' };
        const r = run([
            { state: at(100), views: null },
            { state: other, views: null },
        ]);
        const transport = liveEngineTransport(recorded, () => r)();
        const seen = collect(transport);
        await vi.advanceTimersByTimeAsync(700);
        expect(seen.filter(m => m.type === 'state:full' || m.type === 'state:patch')).toHaveLength(
            3,
        );
        expect(seen.filter(m => m.type === 'state:patch')).toHaveLength(0);
        transport.close();
    });

    it("SHELL-28: a recording's verdict on whether its run reached play never rides on the engine's states", async () => {
        vi.useFakeTimers();
        const other = { ...at(100), locationId: 'e1m2' };
        const r = run([
            { state: at(100), views: null },
            { state: other, views: null },
        ]);
        const transport = liveEngineTransport(recordedPlayed, () => r)();
        const seen = collect(transport);
        await vi.advanceTimersByTimeAsync(700);
        const engine = seen.filter(m => m.type === 'state:full').slice(1);
        expect(engine).toHaveLength(2);
        expect(engine.every(m => !('played' in m))).toBe(true);
        transport.close();
    });

    it('DEMO-23: with no run yet nothing is sent but the recording and the heartbeat', async () => {
        vi.useFakeTimers();
        const transport = liveEngineTransport(recorded, () => null)();
        const seen: string[] = [];
        transport.onmessage = ev =>
            seen.push(String((JSON.parse(String(ev.data)) as { type: string }).type));
        await vi.advanceTimersByTimeAsync(2100);
        expect(seen).toEqual(['hello', 'state:full', 'pack:views', 'heartbeat']);
        transport.close();
    });

    it('DEMO-23: readings counted on the status line; a problem the plugin reports is said on the page, and a good reading after it clears it', async () => {
        vi.useFakeTimers();
        engineBridge.setStatus({ state: 'recorded' });
        const r = run(
            [{ state: at(100), views: null }, null, { state: at(90), views: null }],
            [null, 'over-time: stopped', null],
        );
        const transport = liveEngineTransport(recorded, () => r)();
        collect(transport);
        await vi.advanceTimersByTimeAsync(300);
        expect(engineBridge.status()).toEqual({
            state: 'running',
            readings: 1,
            last: { phase: 'in_stage', locationId: 'e1m1', x: 0, y: 0, heading: 45 },
        });
        await vi.advanceTimersByTimeAsync(250);
        expect(engineBridge.status()).toEqual({ state: 'failed', message: 'over-time: stopped' });
        await vi.advanceTimersByTimeAsync(250);
        expect(engineBridge.status()).toEqual({
            state: 'running',
            readings: 2,
            last: { phase: 'in_stage', locationId: 'e1m1', x: 0, y: 0, heading: 45 },
        });
        transport.close();
    });

    it('DEMO-23: a reading with no position says where it is and no position', async () => {
        vi.useFakeTimers();
        engineBridge.setStatus({ state: 'recorded' });
        const title: GameState = {
            ...at(100),
            phase: 'title',
            locationId: 'title',
            position: null,
        };
        const r = run([{ state: title, views: null }]);
        const transport = liveEngineTransport(recorded, () => r)();
        collect(transport);
        await vi.advanceTimersByTimeAsync(300);
        expect(engineBridge.status()).toEqual({
            state: 'running',
            readings: 1,
            last: { phase: 'title', locationId: 'title', x: null, y: null, heading: null },
        });
        transport.close();
    });

    it('DEMO-23: a plugin that throws out of its reading is said on the page, readings stop and the heartbeat goes on', async () => {
        vi.useFakeTimers();
        engineBridge.setStatus({ state: 'recorded' });
        let polls = 0;
        const r: LiveRun = {
            poll: () => {
                polls += 1;
                throw new Error('the guest broke');
            },
            takeProblem: () => null,
            dispose: () => undefined,
        };
        const transport = liveEngineTransport(recorded, () => r)();
        const seen = collect(transport);
        await vi.advanceTimersByTimeAsync(2600);
        expect(engineBridge.status()).toEqual({ state: 'failed', message: 'the guest broke' });
        expect(polls).toBe(1);
        expect(seen.some(m => m.type === 'heartbeat')).toBe(true);
        transport.close();
    });

    it('DEMO-23: a transport closed before it began starts nothing', async () => {
        vi.useFakeTimers();
        const transport = liveEngineTransport(recorded, () =>
            run([{ state: at(1), views: null }]),
        )();
        const seen = collect(transport);
        transport.close();
        await vi.advanceTimersByTimeAsync(0);
        /* no interval left running behind a closed transport */
        expect(vi.getTimerCount()).toBe(0);
        expect(seen).toEqual([]);
    });
});

describe('starting the plugin over the engine', () => {
    const quickJs = {
        newRuntime: () => {
            throw new Error('no runtime in this test');
        },
    } as unknown as QuickJSWASMModule;
    const starter = (status: number) =>
        createLiveStarter({
            fetchFn: () => Promise.resolve(new Response('code', { status })),
            loadQuickJs: () => Promise.resolve(quickJs),
            log: () => undefined,
        });

    it('DEMO-23: a build with no live plugin code keeps the recording (no starter), any other failure is loud', async () => {
        expect(await starter(404)).toBeNull();
        await expect(starter(500)).rejects.toThrow(/HTTP 500/);
    });

    it('DEMO-23: waits for the engine, and a failed start says why on the page and is not retried', async () => {
        const getRun = await starter(200);
        if (!getRun) throw new Error('no starter');
        expect(getRun()).toBeNull();
        expect(engineBridge.status()).toEqual({ state: 'recorded' });
        const win = engineWindow({ HEAPU8: new Uint8Array(64), _gs_mobj_thinker: () => 3 });
        engineBridge.publish({ window: win, info });
        expect(getRun()).toBeNull();
        const status = engineBridge.status();
        expect(status.state).toBe('failed');
        engineBridge.setStatus({ state: 'recorded' });
        expect(getRun()).toBeNull();
        expect(engineBridge.status()).toEqual({ state: 'recorded' });
    });

    it('DEMO-23: an engine that throws when its memory is asked for is a failed start with its reason, not a quiet nothing', async () => {
        const getRun = await starter(200);
        if (!getRun) throw new Error('no starter');
        const win = engineWindow({
            get HEAPU8(): never {
                throw new Error('the engine was aborted');
            },
            _gs_mobj_thinker: () => 3,
        });
        engineBridge.publish({ window: win, info });
        expect(getRun()).toBeNull();
        expect(engineBridge.status()).toEqual({
            state: 'failed',
            message: 'the engine was aborted',
        });
    });

    it('DEMO-23: a plugin that cannot start yet is asked again for a while, then the failure is said', async () => {
        const real = await loadQuickJs();
        const code = `globalThis.__gs = { describe: () => ${JSON.stringify(
            JSON.stringify({
                id: 'idtech1',
                packs: [],
                sources: [
                    {
                        gameId: 'doom',
                        stateSchemaVersion: 1,
                        capabilities: ['location'],
                        supportedBuildIds: [[info.wasmSha256, { region: 'any' }]],
                        executableHints: ['doom'],
                    },
                ],
            }),
        )}, createSession: () => false, poll: () => null, closeSession: () => undefined, views: () => '{}' };`;
        let clock = 1000;
        const getRun = await createLiveStarter({
            fetchFn: () => Promise.resolve(new Response(code)),
            loadQuickJs: () => Promise.resolve(real),
            log: () => undefined,
            startPatienceMs: 5000,
            now: () => clock,
        });
        if (!getRun) throw new Error('no starter');
        engineBridge.publish({
            window: engineWindow({ HEAPU8: new Uint8Array(64), _gs_mobj_thinker: () => 3 }),
            info,
        });
        expect(getRun()).toBeNull();
        clock += 4000;
        expect(getRun()).toBeNull();
        expect(engineBridge.status()).toEqual({ state: 'recorded' });
        clock += 2000;
        expect(getRun()).toBeNull();
        expect(engineBridge.status().state).toBe('failed');
    });

    it.each([
        { what: 'once is tried once more and starts', slowTries: 1, state: 'running' },
        {
            what: 'twice says so on the page, and is not tried again',
            slowTries: 9,
            state: 'failed',
        },
    ])('DEMO-76: a first start that runs out of time $what', async ({ slowTries, state }) => {
        const real = await loadQuickJs();
        const description = JSON.stringify({
            id: 'idtech1',
            packs: [],
            sources: [
                {
                    gameId: 'doom',
                    stateSchemaVersion: 1,
                    capabilities: ['location'],
                    supportedBuildIds: [[info.wasmSha256, { region: 'any' }]],
                    executableHints: ['doom'],
                },
            ],
        });
        /* a load long enough for the sandbox to ask the clock, which jumps while it is slow */
        const code = `for (let i = 0; i < 300000; i++) {}
                globalThis.__gs = { describe: () => ${JSON.stringify(description)}, createSession: () => true,
                    poll: () => null, closeSession: () => undefined, views: () => '{}' };`;
        const clock = { ms: 0, step: 1000 };
        const getRun = await createLiveStarter({
            fetchFn: () => Promise.resolve(new Response(code)),
            loadQuickJs: () => Promise.resolve(real),
            log: () => undefined,
            now: () => (clock.ms += clock.step),
        });
        if (!getRun) throw new Error('no starter');
        engineBridge.publish({
            window: engineWindow({ HEAPU8: new Uint8Array(64), _gs_mobj_thinker: () => 3 }),
            info,
        });
        expect(getRun()).toBeNull();
        expect(engineBridge.status()).toEqual({ state: 'recorded' });
        const tries = [1, 2, 3].map(i => {
            clock.step = i < slowTries ? 1000 : 0;
            return getRun();
        });
        const run = tries.at(-1);
        expect(engineBridge.status().state).toBe(state);
        /* a clock that is quick again changes nothing once it has been said */
        clock.step = 0;
        expect(getRun() !== null).toBe(state === 'running');
        run?.dispose();
    });

    it('DEMO-23: a plugin that starts over the engine puts the page on "running"', async () => {
        const real = await loadQuickJs();
        const code = `globalThis.__gs = { describe: () => ${JSON.stringify(
            JSON.stringify({
                id: 'idtech1',
                packs: [],
                sources: [
                    {
                        gameId: 'doom',
                        stateSchemaVersion: 1,
                        capabilities: ['location'],
                        supportedBuildIds: [[info.wasmSha256, { region: 'any' }]],
                        executableHints: ['doom'],
                    },
                ],
            }),
        )}, createSession: () => true, poll: () => null, closeSession: () => undefined, views: () => '{}' };`;
        const getRun = await createLiveStarter({
            fetchFn: () => Promise.resolve(new Response(code)),
            loadQuickJs: () => Promise.resolve(real),
            log: () => undefined,
        });
        if (!getRun) throw new Error('no starter');
        engineBridge.publish({
            window: engineWindow({ HEAPU8: new Uint8Array(64), _gs_mobj_thinker: () => 3 }),
            info,
        });
        const started = getRun();
        expect(started).not.toBeNull();
        expect(engineBridge.status()).toEqual({ state: 'running', readings: 0 });
        started?.dispose();
    });
});
