import '../polyfills.js';
import debug from 'debug';
import '../styles.css';
import '../widgets/guide.css';
import '../manual/manual.css';
import '../pad/pad.css';
import type { DemoData } from './demoData.js';
import './demo.css';
import { openMapBuilder } from './buildMap.js';
import quickJsWasm from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { makeLiveTransport } from './liveWiring.js';
import { startDemo, type BuildHooks, type MapInputs } from './startDemo.js';
import { guard } from '@gameslate/sdk';

/*
 * The browser demo's entry (docs/specs/demo-page.md): the real app, with the PC's answers read
 * from the page's own recorded snapshot and a line that replays it. Nothing is sent anywhere.
 */

/** The plugin's asset code, open here over the game's own WAD to build a place's map when it is
 * asked for (DEMO-07, DEMO-51). */
async function openBuilder(get: typeof fetch, data: DemoData, files: MapInputs, hooks: BuildHooks) {
    const code = await get('plugin/assets.js').then(r =>
        r.ok ? r.text() : Promise.reject(new Error(`plugin/assets.js: HTTP ${r.status}`)),
    );
    const worker = new Worker(new URL('./extractWorker.ts', import.meta.url), { type: 'module' });
    return openMapBuilder(
        worker,
        {
            pluginCode: code,
            pluginId: data.pluginId,
            gameId: data.gameId,
            inputs: files.inputs,
            quickJsWasm: files.quickJs,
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
    openMapBuilder: (data, files, hooks) => openBuilder(realFetch, data, files, hooks),
    /* with the plugin's live code in the build the app reads the running engine; without it the
     * recording stays */
    liveTransport: makeLiveTransport({ realFetch, log: text => log('%s', text) }),
}).catch((e: unknown) => {
    /* loud, on the page: a demo that can't start must not look like an empty app */
    const el = document.getElementById('app');
    if (el)
        el.textContent = `The demo could not start: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
});
