import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import debug from 'debug';
import { App } from '../App.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import '../styles.css';
import '../widgets/guide.css';
import { parseDemoData } from './demoData.js';
import { createDemoFetch } from './demoFetch.js';
import './demo.css';
import { installDemoImages } from './demoImages.js';
import { buildMap } from './buildMap.js';
import { EnginePane } from './EnginePane.js';
import { MapBuildStatus } from './MapBuildStatus.js';
import quickJsWasm from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { staticTransport } from './staticTransport.js';

/*
 * The browser demo's entry (docs/specs/demo-page.md): the real app, with the PC's answers read
 * from the page's own recorded snapshot and a line that replays it. Nothing is sent anywhere.
 */

const log = debug('gameslate:demo');
const realFetch = window.fetch.bind(window);

async function start(): Promise<void> {
    const response = await realFetch('demo-data.json');
    if (!response.ok) throw new Error(`demo-data.json: HTTP ${response.status}`);
    const data = parseDemoData(await response.json());
    window.fetch = createDemoFetch({
        routes: data.routes,
        origin: window.location.origin,
        fallback: realFetch,
        onUnanswered: (method, path) => log('not in the demo: %s %s', method, path),
    });
    installDemoImages(data.routes, window.location.origin, path =>
        log('not in the demo: image %s', path),
    );
    const rootElement = document.getElementById('app');
    if (!rootElement) throw new Error('index.html is missing the #app mount element');
    const enginePane = document.getElementById('engine-pane');
    if (!enginePane) throw new Error('index.html is missing the #engine-pane mount element');
    createRoot(enginePane).render(
        <StrictMode>
            <EnginePane />
        </StrictMode>,
    );
    const appRoot = createRoot(rootElement);
    appRoot.render(<MapBuildStatus error={null} />);
    try {
        /* the page's own answers, filled in place: the fetch and image stand-ins hold this object */
        Object.assign(data.routes, await buildLocalMap(realFetch, data.gameId, data.pluginId));
    } catch (e) {
        appRoot.render(<MapBuildStatus error={e instanceof Error ? e.message : String(e)} />);
        throw e;
    }
    appRoot.render(
        <StrictMode>
            <LiveTransportContext.Provider value={staticTransport(data.messages)}>
                <App />
            </LiveTransportContext.Provider>
        </StrictMode>,
    );
}

/** The game's map, built here from its own WAD by the plugin's asset code (DEMO-07). */
async function buildLocalMap(get: typeof fetch, gameId: string, pluginId: string) {
    const [code, wad] = await Promise.all([
        get('plugin/assets.js').then(r =>
            r.ok ? r.text() : Promise.reject(new Error(`plugin/assets.js: HTTP ${r.status}`)),
        ),
        get('game/freedoom1.wad').then(r =>
            r.ok
                ? r.arrayBuffer()
                : Promise.reject(new Error(`game/freedoom1.wad: HTTP ${r.status}`)),
        ),
    ]);
    const worker = new Worker(new URL('./extractWorker.ts', import.meta.url), { type: 'module' });
    return buildMap(worker, {
        pluginCode: code,
        pluginId,
        gameId,
        wad,
        wadName: 'freedoom1.wad',
        /* the Worker's own address is below assets/: give it a whole one */
        quickJsWasm: new URL(quickJsWasm, document.baseURI).href,
    });
}

start().catch((e: unknown) => {
    /* loud, on the page: a demo that can't start must not look like an empty app */
    const el = document.getElementById('app');
    if (el)
        el.textContent = `The demo could not start: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
});
