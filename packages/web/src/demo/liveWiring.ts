import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { DemoData } from './demoData.js';
import type { DemoLine } from './demoLine.js';
import { liveEngineTransport } from './liveEngineTransport.js';
import { createLiveStarter } from './liveStarter.js';
import { loadQuickJsFromBytes } from './quickJsBrowser.js';
import type { LiveTransportFactory } from '../session/liveSocket.js';

export interface LiveWiringDeps {
    realFetch: typeof fetch;
    log: (line: string) => void;
    /** the pieces, by their own names (a test hands its own) */
    parts?: {
        createLiveStarter: typeof createLiveStarter;
        liveEngineTransport: typeof liveEngineTransport;
        loadQuickJsFromBytes: (bytes: ArrayBuffer) => Promise<QuickJSWASMModule>;
    };
}

/**
 * The page's live line (main.tsx hands it to startDemo): the plugin's live code reads the engine
 * and the app follows it. A build with no live code (no plugin/live.js) gives null, and the
 * recording stays (DEMO-23).
 */
export function makeLiveTransport(deps: LiveWiringDeps) {
    const parts = deps.parts ?? { createLiveStarter, liveEngineTransport, loadQuickJsFromBytes };
    return async (
        data: DemoData,
        quickJs: Promise<ArrayBuffer>,
        line: DemoLine,
    ): Promise<LiveTransportFactory | null> => {
        const getRun = await parts.createLiveStarter({
            fetchFn: deps.realFetch,
            loadQuickJs: () => quickJs.then(parts.loadQuickJsFromBytes),
            log: deps.log,
        });
        return getRun ? parts.liveEngineTransport(data.messages, getRun, line) : null;
    };
}
