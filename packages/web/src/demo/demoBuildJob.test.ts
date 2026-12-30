import { MapsBuiltResponseSchema, PluginsResponseSchema } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { DemoRoute } from './demoData.js';
import { startDemoBuildJob } from './demoBuildJob.js';

const route = (body: unknown): DemoRoute => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
});
const BUILT = { state: 'built', at: '2026-12-20T00:00:00.000Z', code: { state: 'current' } };
/* a plugin with two games, both built in the recording: only the demo's game is building */
const plugin = {
    id: 'p',
    name: 'P',
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    installed: null,
    notices: true,
    author: 'a',
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: true, on: true } },
    mayRead: [],
    files: { lines: [], grants: [], accepted: false, problem: null },
    games: [
        { id: 'g', title: 'G', sources: [], unoffered: [], blocked: false, maps: BUILT },
        { id: 'other', title: 'Other', sources: [], unoffered: [], blocked: false, maps: BUILT },
    ],
};
const recorded = () => ({
    '/api/plugins': route({
        plugins: [plugin],
        job: null,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        switchesProblem: null,
        foldersError: null,
        blocks: { problem: null, games: [], folders: [] },
        reading: [],
    }),
    '/api/maps-built/g': route({
        plugin: { pluginId: 'p', name: 'P', version: '1.0.0' },
        maps: BUILT,
    }),
});
const plugins = (routes: Record<string, DemoRoute>) =>
    PluginsResponseSchema.parse(JSON.parse(String(routes['/api/plugins']?.body)));
const mapsOf = (routes: Record<string, DemoRoute>) =>
    plugins(routes).plugins[0]?.games.map(g => `${g.id}:${g.maps.state}`);
const builtOf = (routes: Record<string, DemoRoute>) =>
    MapsBuiltResponseSchema.parse(JSON.parse(String(routes['/api/maps-built/g']?.body))).maps.state;

describe('the map build as the PC would report it (DEMO-37)', () => {
    it("DEMO-37: while it builds, only the demo's game says its maps are none, its own assets alone answer 404, and the job counts", () => {
        const routes = recorded();
        const job = startDemoBuildJob(routes, 'g');
        expect(mapsOf(routes)).toEqual(['g:none', 'other:built']);
        expect(builtOf(routes)).toBe('none');
        expect(job.notBuiltYet('/local-assets/g/icons/a.png')).toBe(true);
        expect(job.notBuiltYet('/local-assets/other/icons/a.png')).toBe(false);
        expect(job.notBuiltYet('/api/packs/g')).toBe(false);
        expect(plugins(routes).job).toMatchObject({ gameId: 'g', state: 'running', total: 0 });
        job.progress(3, 10);
        expect(plugins(routes).job).toMatchObject({ state: 'running', done: 3, total: 10 });
        expect(mapsOf(routes)).toEqual(['g:none', 'other:built']);
    });

    it('DEMO-54: when nothing is waiting, the built files stay the answers, the recorded "built" is back and the job is done with what it counted', () => {
        const routes: Record<string, DemoRoute> = recorded();
        const job = startDemoBuildJob(routes, 'g');
        job.progress(3, 3);
        job.part({ '/local-assets/g/icons/a.png': route('png') });
        job.end();
        expect(routes['/local-assets/g/icons/a.png']?.status).toBe(200);
        /* a place not built is a 404 still, as a PC's: it builds when it is asked for */
        expect(job.notBuiltYet('/local-assets/g/icons/b.png')).toBe(true);
        expect(mapsOf(routes)).toEqual(['g:built', 'other:built']);
        expect(builtOf(routes)).toBe('built');
        expect(plugins(routes).job).toMatchObject({ state: 'done', done: 3, built: 3 });
    });

    it('DEMO-54: the next place asked for runs the job again, from where the count was, with the maps still built', () => {
        const routes: Record<string, DemoRoute> = recorded();
        const job = startDemoBuildJob(routes, 'g');
        job.progress(3, 3);
        job.part({ '/local-assets/g/manifest.json': route('{}') });
        job.end();
        job.begin();
        expect(plugins(routes).job).toMatchObject({ state: 'running', done: 3, total: 3 });
        expect(mapsOf(routes)).toEqual(['g:built', 'other:built']);
        job.progress(4, 4);
        expect(plugins(routes).job).toMatchObject({ state: 'running', done: 4, total: 4 });
    });

    it('MAP-52, DEMO-37: a part stored while it builds is answered at once, the rest still 404, and the PC still reports the job running', () => {
        const routes: Record<string, DemoRoute> = recorded();
        const job = startDemoBuildJob(routes, 'g');
        job.progress(1, 2);
        job.part({ '/local-assets/g/manifest.json': route('{}') });
        expect(routes['/local-assets/g/manifest.json']?.status).toBe(200);
        expect(job.notBuiltYet('/local-assets/g/maps/b.svg')).toBe(true);
        expect(plugins(routes).job).toMatchObject({ state: 'running', done: 1, total: 2 });
        expect(mapsOf(routes)).toEqual(['g:none', 'other:built']);
    });

    it('DEMO-55: a place that failed is said with why and the count it had, what was built stands, and the next place asked for clears it', () => {
        const routes: Record<string, DemoRoute> = recorded();
        const job = startDemoBuildJob(routes, 'g');
        job.progress(2, 3);
        job.part({ '/local-assets/g/maps/a.svg': route('<svg/>') });
        job.fail('e1m9: malformed');
        expect(plugins(routes).job).toMatchObject({
            state: 'failed',
            done: 2,
            total: 3,
            error: 'e1m9: malformed',
        });
        expect(routes['/local-assets/g/maps/a.svg']?.status).toBe(200);
        expect(mapsOf(routes)).toEqual(['g:built', 'other:built']);
        job.begin();
        expect(plugins(routes).job).toMatchObject({ state: 'running' });
        expect(plugins(routes).job?.error).toBeUndefined();
    });

    it('DEMO-55: a failure with nothing built says the maps are none', () => {
        const routes = recorded();
        const job = startDemoBuildJob(routes, 'g');
        job.fail('the builder stopped');
        expect(mapsOf(routes)).toEqual(['g:none', 'other:built']);
        expect(job.notBuiltYet('/local-assets/g/icons/a.png')).toBe(true);
    });

    it("DEMO-37: a recording without the PC's plugin list or its built maps is a build fault, said", () => {
        const noPlugins: Record<string, DemoRoute> = recorded();
        delete noPlugins['/api/plugins'];
        expect(() => startDemoBuildJob(noPlugins, 'g')).toThrow(
            'the demo recording has no /api/plugins',
        );
        expect(() => startDemoBuildJob(recorded(), 'h')).toThrow(
            'the demo recording has no /api/maps-built/h',
        );
    });
});
