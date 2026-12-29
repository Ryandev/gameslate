import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import debug from 'debug';
import { App } from '../App.js';
import { ChatOffContext } from '../chat/chatOff.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import { parseDemoData, type DemoData, type DemoRoute } from './demoData.js';
import { startDemoBuildJob } from './demoBuildJob.js';
import { createDemoFetch } from './demoFetch.js';
import { installDemoImages } from './demoImages.js';
import { createDemoLine, type DemoLine } from './demoLine.js';
import { DemoFooter } from './DemoFooter.js';
import { DemoFrame, type StepDownloads } from './DemoLoading.js';
import { seedDemoSpoilers } from './demoSpoilers.js';
import { DemoIntro } from './DemoIntro.js';
import { downloads, getSize } from './downloads.js';
import { ENGINE_JS_PATH, ENGINE_WASM_PATH } from './engineGuard.js';
import { EnginePane, type EngineFiles } from './EnginePane.js';
import { createLevelQueue } from './levelQueue.js';
import { isStage, startStage } from './stage.js';
import { loadSteps, type StepId } from './loadSteps.js';
import type { MapBuilder } from './buildMap.js';
import { staticTransport } from './staticTransport.js';
import type { LiveTransportFactory } from '../session/liveSocket.js';
import { guard } from '@gameslate/sdk';

const log = debug('gameslate:demo');
const CHAT_OFF =
    'The AI chat is off in the demo: it would send your questions to an AI provider, and this page sends nothing anywhere. Install GameSlate to chat about your own game.';

/** The game's files, downloaded once (DEMO-35), and QuickJS's WebAssembly (DEMO-34). */
export interface MapInputs {
    inputs: Array<{ name: string; bytes: ArrayBuffer }>;
    quickJs: ArrayBuffer;
}

/** What the map builder tells the page as it goes. */
export interface BuildHooks {
    onProgress: (done: number, total: number) => void;
    onPart: (routes: Record<string, DemoRoute>) => void;
}

export interface DemoDeps {
    /** the page's own `fetch`, before the demo replaces it */
    realFetch: typeof fetch;
    /** where QuickJS's WebAssembly is, from the page (its size is in the page's data) */
    quickJsPath: string;
    /** opens the plugin's asset code over the game's own files (DEMO-07), to build the map of a
     * place when it is asked for (DEMO-51), saying each asset through (DEMO-36) and the files of
     * each part as it lands (MAP-52) */
    openMapBuilder(data: DemoData, files: MapInputs, hooks: BuildHooks): Promise<MapBuilder>;
    /** the app's line: with the plugin's live code in the build it reads the running engine; when
     * this is absent or answers null the recording stays */
    liveTransport?(
        data: DemoData,
        quickJs: Promise<ArrayBuffer>,
        line: DemoLine,
    ): Promise<LiveTransportFactory | null>;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Marks a step through, or failed, as its work ends; the work's own result is passed on. */
function settle<T>(id: StepId, work: Promise<T>): Promise<T> {
    work.then(
        () => loadSteps.set(id, 'done'),
        (e: unknown) => {
            log('%s failed: %s', id, errorText(e));
            loadSteps.set(id, 'failed');
        },
    );
    return work;
}

function mountInto(id: string): HTMLElement {
    const el = document.getElementById(id);
    guard(el, `index.html is missing the #${id} mount element`);
    return el;
}

/** The page's downloads, started at once and each with its progress (DEMO-34, DEMO-35). */
function startDownloads(deps: DemoDeps, data: DemoData) {
    const get = (path: string) => downloads.fetch(deps.realFetch, path, getSize(data.sizes, path));
    const inputs = data.inputs.map(i => ({ ...i, bytes: get(i.path) }));
    const allInputs = settle(
        'gameFiles',
        Promise.all(inputs.map(i => i.bytes.then(bytes => ({ name: i.name, bytes })))),
    );
    const quickJs = settle('sandbox', get(deps.quickJsPath));
    const files: EngineFiles = {
        sizes: data.sizes,
        gamePaths: data.inputs.map(i => i.path),
        gameFile: name => inputs.find(i => i.name === name)?.bytes ?? null,
    };
    const paths: StepDownloads = {
        engineFiles: [ENGINE_WASM_PATH, ENGINE_JS_PATH],
        gameFiles: files.gamePaths,
        sandbox: [deps.quickJsPath],
    };
    return { allInputs, quickJs, files, paths };
}

const NO_PLACE = 'The recording does not say which level the player is in, so no map was built';

/** The place the recording opens on, where the live reading will start (MAP-51): its part is
 * built first. */
export function firstLocationOf(messages: DemoData['messages']): string | undefined {
    for (const m of messages) if (m.type === 'state:full') return m.state?.locationId;
    return undefined;
}

/** The maps, built behind the running app (DEMO-37) a place at a time (DEMO-51): the place the
 * recording opens on now, and each place the live reading enters when it does (DEMO-52). The
 * count is the job the app's Map shows, and each part is said on the app's line, so the map and
 * the pictures load in place. */
function buildBehindTheApp(
    deps: DemoDeps,
    data: DemoData,
    page: {
        got: ReturnType<typeof startDownloads>;
        job: ReturnType<typeof startDemoBuildJob>;
        line: DemoLine;
    },
): void {
    const { got, job, line } = page;
    const updated = () => line.announce({ type: 'assets:updated', gameId: data.gameId });
    const queue = createLevelQueue({
        job,
        open: async () => {
            try {
                const [inputs, quickJs] = await Promise.all([got.allInputs, got.quickJs]);
                loadSteps.set('map', 'working');
                /* the Worker takes copies: the engine's frame and the live reader keep the originals */
                const builder = await deps.openMapBuilder(
                    data,
                    {
                        inputs: inputs.map(i => ({ ...i, bytes: i.bytes.slice(0) })),
                        quickJs: quickJs.slice(0),
                    },
                    {
                        onProgress: (done, total) => {
                            loadSteps.setMapProgress({ done, total });
                            job.progress(done, total);
                        },
                        /* a part stored: its files are the page's answers and the app loads them in place */
                        onPart: routes => {
                            job.part(routes);
                            updated();
                        },
                    },
                );
                return builder;
            } catch (e) {
                /* Rethrown to the queue, which says it on the place asked for; the step fails here */
                log('the map builder could not be opened: %s', errorText(e));
                loadSteps.set('map', 'failed');
                throw e;
            }
        },
        settled: s => {
            if (s.outcome === 'failed') log('%s could not be built: %s', s.place, s.message);
            /* a place that failed on its own leaves the builder open and the step done; only a Worker that stopped fails it */
            loadSteps.set('map', s.outcome === 'failed' && s.stopped ? 'failed' : 'done');
            if (s.outcome !== 'built') return;
            try {
                updated();
            } catch (e) {
                /* Reported: a listener's fault is not a failed build; the map is built but the app was not told, so the step says it failed */
                console.error('[gameslate] the map was built but the app was not told:', e);
                loadSteps.set('map', 'failed');
            }
        },
    });
    /* the page lives as long as the tab: the line is never unsubscribed from */
    void line.onEnter(place => queue.need(place));
    const first = firstLocationOf(data.messages);
    if (first !== undefined) queue.need(first);
    else {
        /* nothing says which level to build (DEMO-56): said, rather than left building nothing; the first place the live reading enters takes it away */
        log('the recording opens on no place: no map is built until the reading enters one');
        job.fail(NO_PLACE);
        loadSteps.set('map', 'failed');
    }
}

/**
 * Starts the demo page in islands (DEMO-37): the header, the game's stage with its own downloads,
 * and the app at once, dimmed under the loading list until it is connected (DEMO-44); the map builds
 * behind the app, which shows its progress on the Map and loads it in place when it is done. A failure to read the page's own
 * data throws (the caller shows it); a map that could not be built is said on the Map and in the
 * list, and the rest of the app runs on.
 */
export async function startDemo(deps: DemoDeps): Promise<void> {
    const response = await deps.realFetch('demo-data.json');
    guard(response.ok, `demo-data.json: HTTP ${response.status}`);
    const data = parseDemoData(await response.json());
    const job = startDemoBuildJob(data.routes, data.gameId);
    window.fetch = createDemoFetch({
        routes: data.routes,
        origin: window.location.origin,
        fallback: deps.realFetch,
        onUnanswered: (method, path) => log('not in the demo: %s %s', method, path),
        notBuiltYet: job.notBuiltYet,
    });
    installDemoImages(data.routes, window.location.origin, path =>
        log('not in the demo: image %s', path),
    );
    const rootElement = mountInto('app');
    try {
        seedDemoSpoilers(window.localStorage, data.gameId);
    } catch {
        /* Recovered: no storage at all: the question shows */
    }
    const got = startDownloads(deps, data);
    /* on the front page's own screens nothing but the game and the app shows (SITE-25) */
    const onStage = isStage(window.location.search);
    if (onStage) startStage(data.sizes);
    createRoot(mountInto('demo-top')).render(
        <StrictMode>
            <DemoIntro film={data.hero === true} />
        </StrictMode>,
    );
    createRoot(mountInto('engine-pane')).render(
        <StrictMode>
            <EnginePane files={got.files} onStage={onStage} />
        </StrictMode>,
    );
    createRoot(mountInto('demo-foot')).render(
        <StrictMode>
            <DemoFooter />
        </StrictMode>,
    );
    const line = createDemoLine();
    /* the live step is under way while the reader loads, and through at the app's first reading
     * (DEMO-32); the recording needs none */
    if (deps.liveTransport) loadSteps.set('live', 'working');
    const live = await deps.liveTransport?.(data, got.quickJs, line);
    if (!live) loadSteps.set('live', 'skipped');
    const transport = live ?? staticTransport(data.messages, line);
    createRoot(rootElement).render(
        <StrictMode>
            <DemoFrame paths={got.paths} sizes={data.sizes}>
                <ChatOffContext.Provider value={CHAT_OFF}>
                    <LiveTransportContext.Provider value={transport}>
                        <App />
                    </LiveTransportContext.Provider>
                </ChatOffContext.Provider>
            </DemoFrame>
        </StrictMode>,
    );
    buildBehindTheApp(deps, data, { got, job, line });
}
