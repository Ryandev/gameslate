import {
    MapsBuiltResponseSchema,
    PluginsResponseSchema,
    guard,
    type JobStatus,
} from '@mabelguide/sdk';
import type { DemoRoute } from './demoData.js';

/*
 * The map build in the browser as the PC would report a build (DEMO-37, DEMO-54): while a place's
 * parts build, the page's answers say what a PC with nothing built yet says (the game's local
 * assets 404, its maps "none" until something is built) and `/api/plugins` carries the running job
 * with its real count, which the app's Map shows where the map will be (MAP-45); when nothing is
 * waiting the recorded "built" answers are put back, and the job says it is done, or failed for
 * the place asked for last (DEMO-55). It goes round again for each place asked for. The
 * recording's own answers are the starting point: a recording without them fails here, loudly.
 */

/** What the folder is called in the job: the browser builds from the page's own copy. */
const FOLDER = 'this page';

export interface DemoBuildJob {
    /** whether a read of `path` is one the PC would answer 404 now: a file of the game's local
     * assets that is not built (yet) */
    notBuiltYet: (path: string) => boolean;
    /** a place's parts start to build: the job runs, and its last failure is no longer said */
    begin: () => void;
    progress: (done: number, total: number) => void;
    /** files one part has written become the PC's answers while the build goes on, so the place
     * they build draws at once (MAP-52); the PC still reports the job running */
    part: (built: Record<string, DemoRoute>) => void;
    /** nothing is waiting: the job is done, and the recorded "built" answers stand once a part has
     * been built */
    end: () => void;
    /** the place asked for last could not be built: the job says why, and the files already built
     * stand (DEMO-55) */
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
    /* a part has landed; the recorded "built" answers are put back once a build has ended with one */
    let landed = false;
    let anyBuilt = false;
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
        notBuiltYet: path => path.startsWith(localBase),
        begin: () => {
            const { error: _said, ...rest } = job;
            job = { ...rest, state: 'running' };
            write(!anyBuilt);
        },
        progress: (done, total) => {
            job = { ...job, done, total };
            write(!anyBuilt);
        },
        part: built => {
            Object.assign(routes, built);
            landed = true;
        },
        end: () => {
            const { error: _said, ...rest } = job;
            anyBuilt = landed;
            job = { ...rest, state: 'done', built: job.done };
            write(!anyBuilt);
        },
        fail: message => {
            anyBuilt = landed;
            job = { ...job, state: 'failed', built: job.done, error: message };
            write(!anyBuilt);
        },
    };
}
