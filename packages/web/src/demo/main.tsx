import debug from 'debug';
import '../styles.css';
import '../widgets/guide.css';
import type { DemoData } from './demoData.js';
import './demo.css';
import { buildMap } from './buildMap.js';
import quickJsWasm from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { liveEngineTransport } from './liveEngineTransport.js';
import { createLiveStarter } from './liveStarter.js';
import { loadQuickJsFromBytes } from './quickJsBrowser.js';
import { startDemo, type BuildHooks, type MapInputs } from './startDemo.js';
import { guard } from '@gameslate/sdk';

/*
 * The browser demo's entry (docs/specs/demo-page.md): the real app, with the PC's answers read
 * from the page's own recorded snapshot and a line that replays it. Nothing is sent anywhere.
 */

/** The game's map, built here from its own WAD by the plugin's asset code (DEMO-07). */
async function buildLocalMap(
    get: typeof fetch,
    data: DemoData,
    files: MapInputs,
    hooks: BuildHooks,
) {
    const code = await get('plugin/assets.js').then(r =>
        r.ok ? r.text() : Promise.reject(new Error(`plugin/assets.js: HTTP ${r.status}`)),
    );
    const worker = new Worker(new URL('./extractWorker.ts', import.meta.url), { type: 'module' });
    return buildMap(
        worker,
        {
            pluginCode: code,
            pluginId: data.pluginId,
            gameId: data.gameId,
            inputs: files.inputs,
            quickJsWasm: files.quickJs,
            firstLocation: hooks.firstLocation,
        },
        { onProgress: hooks.onProgress, onPart: hooks.onPart },
    );
}

/* QuickJS's address as a path from the page, as the build wrote its size (DEMO-34) */
const pageBase = new URL('.', document.baseURI).href;
const quickJsHref = new URL(quickJsWasm, document.baseURI).href;
guard(quickJsHref.startsWith(pageBase), `QuickJS is not beside the page: ${quickJsHref}`);
const quickJsPath = quickJsHref.slice(pageBase.length);

const log = debug('gameslate:demo');
const realFetch = window.fetch.bind(window);
startDemo({
    realFetch,
    quickJsPath,
    buildLocalMap: (data, files, hooks) => buildLocalMap(realFetch, data, files, hooks),
    /* with the plugin's live code in the build the app reads the running engine; without it the
     * recording stays */
    liveTransport: async (data, quickJs, line) => {
        const getRun = await createLiveStarter({
            fetchFn: realFetch,
            loadQuickJs: () => quickJs.then(loadQuickJsFromBytes),
            log: text => log('%s', text),
        });
        return getRun ? liveEngineTransport(data.messages, getRun, line) : null;
    },
}).catch((e: unknown) => {
    /* loud, on the page: a demo that can't start must not look like an empty app */
    const el = document.getElementById('app');
    if (el)
        el.textContent = `The demo could not start: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
});
