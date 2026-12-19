import type { GameState, ServerWsMessage } from '@gameslate/sdk';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { engineBridge } from './engineBridge.js';
import { engineMemoryOf } from './engineAccess.js';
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
const recorded = [hello, full, views] as unknown as ServerWsMessage[];

function run(readings: Array<{ state: unknown; views: unknown } | null>): LiveRun {
    let i = 0;
    return {
        poll: () => {
            const next = readings[i++] ?? null;
            return next as ReturnType<LiveRun['poll']>;
        },
        dispose: () => undefined,
    };
}

describe('the live line of a page with an engine', () => {
    it("DEMO-23: the recording first, then the plugin's readings as state messages with rising seq; views only when they change", async () => {
        vi.useFakeTimers();
        const reading = (health: number, facts: string[]) => ({
            state: { phase: 'in_stage', health } as unknown as GameState,
            views: { facts, statusStrip: null, timelines: [] },
        });
        const r = run([reading(100, ['x']), reading(90, ['x']), null, reading(80, ['y'])]);
        const transport = liveEngineTransport(recorded, () => r)();
        const seen: Array<Record<string, unknown>> = [];
        transport.onmessage = ev =>
            seen.push(JSON.parse(String(ev.data)) as Record<string, unknown>);
        await vi.advanceTimersByTimeAsync(0);
        expect(seen.map(m => m.type)).toEqual(['hello', 'state:full', 'pack:views']);
        await vi.advanceTimersByTimeAsync(1100);
        const states = seen.filter(m => m.type === 'state:full').slice(1);
        expect(states.map(m => m.seq)).toEqual([3, 4, 5]);
        expect(states.map(m => (m.state as { health: number }).health)).toEqual([100, 90, 80]);
        /* the views changed twice in the readings ('x' first, then 'y'), not three times */
        expect(seen.filter(m => m.type === 'pack:views')).toHaveLength(3);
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
});
