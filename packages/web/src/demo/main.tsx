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
import { EnginePane } from './EnginePane.js';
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
    createRoot(rootElement).render(
        <StrictMode>
            <LiveTransportContext.Provider value={staticTransport(data.messages)}>
                <App />
            </LiveTransportContext.Provider>
        </StrictMode>,
    );
}

start().catch((e: unknown) => {
    /* loud, on the page: a demo that can't start must not look like an empty app */
    const el = document.getElementById('app');
    if (el)
        el.textContent = `The demo could not start: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
});
