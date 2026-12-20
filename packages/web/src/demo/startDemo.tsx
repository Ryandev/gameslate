import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import debug from 'debug';
import { App } from '../App.js';
import { ChatOffContext } from '../chatOff.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import { parseDemoData, type DemoData, type DemoRoute } from './demoData.js';
import { createDemoFetch } from './demoFetch.js';
import { installDemoImages } from './demoImages.js';
import { DemoFooter } from './DemoFooter.js';
import { seedDemoSpoilers } from './demoSpoilers.js';
import { DemoIntro } from './DemoIntro.js';
import { EnginePane } from './EnginePane.js';
import { loadSteps } from './loadSteps.js';
import { DemoLoading, MapBuildStatus } from './MapBuildStatus.js';
import { staticTransport } from './staticTransport.js';
import type { LiveTransportFactory } from '../session/liveSocket.js';
import { guard } from '@gameslate/sdk';

const log = debug('gameslate:demo');
const CHAT_OFF =
    'The AI chat is off in the demo: it would send your questions to an AI provider, and this page sends nothing anywhere. Install GameSlate to chat about your own game.';

export interface DemoDeps {
    /** the page's own `fetch`, before the demo replaces it */
    realFetch: typeof fetch;
    /** builds the game's map from its own files (DEMO-07) */
    buildLocalMap(data: DemoData): Promise<Record<string, DemoRoute>>;
    /** the app's line: with the plugin's live code in the build it reads the running engine; when
     * this is absent or answers null the recording stays */
    liveTransport?(data: DemoData): Promise<LiveTransportFactory | null>;
}

/**
 * Starts the demo page: the recording, the engine pane, the map's building state, then the app.
 * A failure to read the page's own data throws (the caller shows it); a map that could not be
 * built is shown on the page in the app's place and is not thrown, or the caller's generic
 * message would overwrite it before the page drew it.
 */
export async function startDemo(deps: DemoDeps): Promise<void> {
    const response = await deps.realFetch('demo-data.json');
    guard(response.ok, `demo-data.json: HTTP ${response.status}`);
    const data = parseDemoData(await response.json());
    window.fetch = createDemoFetch({
        routes: data.routes,
        origin: window.location.origin,
        fallback: deps.realFetch,
        onUnanswered: (method, path) => log('not in the demo: %s %s', method, path),
    });
    installDemoImages(data.routes, window.location.origin, path =>
        log('not in the demo: image %s', path),
    );
    const rootElement = document.getElementById('app');
    guard(rootElement, 'index.html is missing the #app mount element');
    const mount = (id: string): HTMLElement => {
        const el = document.getElementById(id);
        guard(el, `index.html is missing the #${id} mount element`);
        return el;
    };
    createRoot(mount('demo-top')).render(
        <StrictMode>
            <DemoIntro film={data.hero === true} />
        </StrictMode>,
    );
    createRoot(mount('engine-pane')).render(
        <StrictMode>
            <EnginePane />
        </StrictMode>,
    );
    createRoot(mount('demo-foot')).render(
        <StrictMode>
            <DemoFooter />
        </StrictMode>,
    );
    const appRoot = createRoot(rootElement);
    loadSteps.set('map', 'working');
    appRoot.render(<MapBuildStatus error={null} />);
    try {
        /* the page's own answers, filled in place: the fetch and image stand-ins hold this object */
        Object.assign(data.routes, await deps.buildLocalMap(data));
    } catch (e) {
        /* Recovered: the map build's failure is logged and shown as a failed step; the demo itself still loads. */
        const message = e instanceof Error ? e.message : String(e);
        log('the map could not be built: %s', message);
        loadSteps.set('map', 'failed');
        appRoot.render(<MapBuildStatus error={message} />);
        return;
    }
    loadSteps.set('map', 'done');
    try {
        seedDemoSpoilers(window.localStorage, data.gameId);
    } catch {
        /* no storage at all: the question shows */
    }
    /* the live step is under way while the reader loads, and through at the app's first reading
     * (DEMO-32); the recording needs none */
    if (deps.liveTransport) loadSteps.set('live', 'working');
    const live = await deps.liveTransport?.(data);
    if (!live) loadSteps.set('live', 'skipped');
    const transport = live ?? staticTransport(data.messages);
    appRoot.render(
        <StrictMode>
            <ChatOffContext.Provider value={CHAT_OFF}>
                <LiveTransportContext.Provider value={transport}>
                    <App />
                </LiveTransportContext.Provider>
            </ChatOffContext.Provider>
            <DemoLoading />
        </StrictMode>,
    );
}
