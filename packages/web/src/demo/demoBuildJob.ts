import {
    MapsBuiltResponseSchema,
    PluginsResponseSchema,
    guard,
    type JobStatus,
} from '@gameslate/sdk';
import type { DemoRoute } from './demoData.js';

/*
 * The map build in the browser as the PC would report a build (DEMO-37): while it runs, the
 * page's answers say what a PC with nothing built yet says (the game's local assets 404, its maps
 * "none") and `/api/plugins` carries the running job with its real count, which the app's Map
 * shows where the map will be (MAP-45); when it ends, the built files and the recorded "built"
 * answers are put back, and the job says it is done or failed. The recording's own answers are
 * the starting point: a recording without them fails here, loudly.
 */

/** What the folder is called in the job: the browser builds from the page's own copy. */
const FOLDER = 'this page';

export interface DemoBuildJob {
    /** whether a read of `path` is one the PC would answer 404 now: nothing built yet */
    notBuiltYet: (path: string) => boolean;
    progress: (done: number, total: number) => void;
    /** files one part has written become the PC's answers while the build goes on, so the place
     * they build draws at once (MAP-52); the PC still reports the job running */
    part: (built: Record<string, DemoRoute>) => void;
    /** the built files become the PC's answers, and the job is done */
    finish: (built: Record<string, DemoRoute>) => void;
    fail: (message: string) => void;
}

function getRoute(routes: Record<string, DemoRoute>, path: string): DemoRoute {
    const route = routes[path];
    guard(route && typeof route.body === 'string', `the demo recording has no ${path}`);
    return route;
}

/** Starts the job in `routes` (changed in place: the page's fetch stand-in reads this object). */
export function startDemoBuildJob(routes: Record<string, DemoRoute>, gameId: string): DemoBuildJob {
    const pluginsPath = '/api/plugins';
    const builtPath = `/api/maps-built/${encodeURIComponent(gameId)}`;
    const plugins = PluginsResponseSchema.parse(
        JSON.parse(String(getRoute(routes, pluginsPath).body)),
    );
    const builtRoute = getRoute(routes, builtPath);
    const recordedBuilt = MapsBuiltResponseSchema.parse(JSON.parse(String(builtRoute.body)));
    const localBase = `/local-assets/${gameId}/`;
    let building = true;
    /* what parts have put in `routes`, taken out again if the build fails (DEMO-21) */
    const early = new Set<string>();
    let job: JobStatus = {
        id: 1,
        gameId,
        folder: FOLDER,
        state: 'running',
        total: 0,
        done: 0,
        built: 0,
        upToDate: 0,
        failed: 0,
        notes: [],
        failures: [],
    };
    const write = (mapsNone: boolean): void => {
        const games = (g: (typeof plugins.plugins)[number]['games'][number]) =>
            mapsNone && g.id === gameId ? { ...g, maps: { state: 'none' as const } } : g;
        routes[pluginsPath] = {
            status: 200,
            contentType: 'application/json; charset=utf-8',
            body: JSON.stringify({
                ...plugins,
                plugins: plugins.plugins.map(p => ({ ...p, games: p.games.map(games) })),
                job,
            }),
        };
        routes[builtPath] = mapsNone
            ? {
                  status: 200,
                  contentType: 'application/json; charset=utf-8',
                  body: JSON.stringify({ ...recordedBuilt, maps: { state: 'none' } }),
              }
            : { ...builtRoute };
    };
    write(true);
    return {
        notBuiltYet: path => building && path.startsWith(localBase),
        progress: (done, total) => {
            job = { ...job, done, total };
            write(true);
        },
        part: built => {
            Object.assign(routes, built);
            for (const path of Object.keys(built)) early.add(path);
        },
        finish: built => {
            Object.assign(routes, built);
            building = false;
            job = { ...job, state: 'done', done: job.total, built: job.total };
            write(false);
        },
        fail: message => {
            /* a map half built is never shown as built (DEMO-21) */
            for (const path of early) delete routes[path];
            early.clear();
            job = { ...job, state: 'failed', error: message };
            write(true);
        },
    };
}
