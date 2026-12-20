import { describe, expect, it, vi } from 'vitest';
import type { DemoData } from './demoData.js';
import type { DemoLine } from './demoLine.js';
import type { LiveRun } from './liveRunner.js';
import type { LiveStarterOptions } from './liveStarter.js';
import { makeLiveTransport } from './liveWiring.js';

/* main.tsx's live wiring (DEMO-23): a build with the plugin's live code follows the engine, one
 * without it keeps the recording */
const data = { messages: [{ type: 'ping' }] } as unknown as DemoData;
const line = {} as DemoLine;
const bytes = new ArrayBuffer(4);

function parts(getRun: (() => LiveRun | null) | null) {
    const factory = () => {
        throw new Error('not called');
    };
    return {
        createLiveStarter: vi.fn((_options: LiveStarterOptions) => Promise.resolve(getRun)),
        liveEngineTransport: vi.fn(() => factory),
        loadQuickJsFromBytes: vi.fn(() => Promise.reject(new Error('not loaded here'))),
        factory,
    };
}

describe('the demo page live wiring', () => {
    it('DEMO-23: no live code in the build gives no live line, so the recording stays', async () => {
        const p = parts(null);
        const live = makeLiveTransport({ realFetch: fetch, log: () => {}, parts: p });
        expect(await live(data, Promise.resolve(bytes), line)).toBeNull();
        expect(p.liveEngineTransport).not.toHaveBeenCalled();
    });

    it("DEMO-23: live code gives the engine line over the snapshot's messages and the page's line, with the page's fetch", async () => {
        const getRun = () => null;
        const p = parts(getRun);
        const realFetch = vi.fn() as unknown as typeof fetch;
        const live = makeLiveTransport({ realFetch, log: () => {}, parts: p });
        expect(await live(data, Promise.resolve(bytes), line)).toBe(p.factory);
        expect(p.liveEngineTransport).toHaveBeenCalledWith(data.messages, getRun, line);
        expect(p.createLiveStarter.mock.calls[0]?.[0]).toMatchObject({ fetchFn: realFetch });
    });

    it('DEMO-23: QuickJS loads from the wasm bytes the page fetched, when the starter asks for it', async () => {
        const p = parts(null);
        p.createLiveStarter.mockImplementation(async o => {
            await o.loadQuickJs().catch(() => undefined);
            return null;
        });
        await makeLiveTransport({ realFetch: fetch, log: () => {}, parts: p })(
            data,
            Promise.resolve(bytes),
            line,
        );
        expect(p.loadQuickJsFromBytes).toHaveBeenCalledWith(bytes);
    });
});
