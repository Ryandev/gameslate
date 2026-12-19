import debug from 'debug';
import '../styles.css';
import '../widgets/guide.css';
import type { DemoData } from './demoData.js';
import './demo.css';
import { buildMap } from './buildMap.js';
import quickJsWasm from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { liveEngineTransport } from './liveEngineTransport.js';
import { createLiveStarter } from './liveStarter.js';
import { loadQuickJsInBrowser } from './quickJsBrowser.js';
import { startDemo } from './startDemo.js';

/*
 * The browser demo's entry (docs/specs/demo-page.md): the real app, with the PC's answers read
 * from the page's own recorded snapshot and a line that replays it. Nothing is sent anywhere.
 */

/** The game's map, built here from its own WAD by the plugin's asset code (DEMO-07). */
async function buildLocalMap(get: typeof fetch, data: DemoData) {
    const code = await get('plugin/assets.js').then(r =>
        r.ok ? r.text() : Promise.reject(new Error(`plugin/assets.js: HTTP ${r.status}`)),
    );
    const files = await Promise.all(
        data.inputs.map(i =>
            get(i.path).then(r =>
                r.ok
                    ? r.arrayBuffer().then(bytes => ({ name: i.name, bytes }))
                    : Promise.reject(new Error(`${i.path}: HTTP ${r.status}`)),
            ),
        ),
    );
    const worker = new Worker(new URL('./extractWorker.ts', import.meta.url), { type: 'module' });
    return buildMap(worker, {
        pluginCode: code,
        pluginId: data.pluginId,
        gameId: data.gameId,
        inputs: files,
        /* the Worker's own address is below assets/: give it a whole one */
        quickJsWasm: new URL(quickJsWasm, document.baseURI).href,
    });
}

const log = debug('gameslate:demo');
const realFetch = window.fetch.bind(window);
startDemo({
    realFetch,
    buildLocalMap: data => buildLocalMap(realFetch, data),
    /* with the plugin's live code in the build the app reads the running engine; without it the
     * recording stays */
    liveTransport: async data => {
        const getRun = await createLiveStarter({
            fetchFn: realFetch,
            loadQuickJs: () => loadQuickJsInBrowser(new URL(quickJsWasm, document.baseURI).href),
            log: line => log('%s', line),
        });
        return getRun ? liveEngineTransport(data.messages, getRun) : null;
    },
}).catch((e: unknown) => {
    /* loud, on the page: a demo that can't start must not look like an empty app */
    const el = document.getElementById('app');
    if (el)
        el.textContent = `The demo could not start: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
});
