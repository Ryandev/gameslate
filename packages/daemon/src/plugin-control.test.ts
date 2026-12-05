import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PluginManifestSchema, PluginsResponseSchema } from '@gameslate/sdk';
import type { GamePlugin } from '@gameslate/sources';
import type { JobResult } from './assets/job.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { folderInputs, PluginControl, registryInputsFor } from './plugin-control.js';
import type { LoadedPlugins } from './plugin-loader.js';
import { PluginSettings } from './plugin-settings.js';

let home = '';
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-home-'));
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const source = (gameId: string): GamePlugin => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: new Map(),
    executableHints: [],
    createSession: () => null,
});

function loaded(after?: () => Promise<void>): LoadedPlugins {
    const manifest = PluginManifestSchema.parse({
        id: 'demo',
        name: 'Demo plugin',
        version: '1.0.0',
        sdkApi: 3,
        testedWith: ['1.0.0'],
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        games: [
            {
                id: 'g',
                title: 'Game',
                inputs: [{ label: 'Steam copy', folders: ['~/missing/one', '~/games/g'] }],
            },
        ],
    });
    return {
        plugins: [{ manifest, dir: '/nowhere' }],
        packs: [],
        sources: [source('g')],
        assets: new Map([['g', { pluginId: 'demo', code: '' }]]),
        registry: new Map([['g', '/plugins/demo/registry']]),
        afterAssets: new Map(after ? [['g', after]] : []),
        hidden: [],
    };
}

function control(
    opts: {
        onLiveSources?: (s: GamePlugin[]) => void;
        after?: () => Promise<void>;
        result?: JobResult;
        onAssetsUpdated?: (gameId: string) => void;
    } = {},
) {
    const configDir = path.join(home, '.config');
    const result = opts.result ?? { built: 1, upToDate: 0, failed: 0, cancelled: false };
    return new PluginControl({
        loaded: loaded(opts.after),
        startAssetJob: () => ({ done: Promise.resolve(result), cancel: () => {} }),
        settings: new PluginSettings(configDir),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: opts.onLiveSources ?? (() => {}),
        onAssetsUpdated: opts.onAssetsUpdated ?? (() => {}),
        log: () => {},
    });
}

/* a job from the offered folder, with map building on, once it has finished */
async function finishedJob(c: PluginControl) {
    fs.mkdirSync(path.join(home, 'games', 'g'), { recursive: true });
    c.setFeature('demo', 'assets', true);
    expect(c.startJob('g', '~/games/g')).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 0));
    return c.currentJob();
}

describe('PluginControl', () => {
    it("lists plugins with their switches, offering only the manifest's folders that exist", () => {
        fs.mkdirSync(path.join(home, 'games/g'), { recursive: true });
        const [view] = control().list();
        expect(view).toMatchObject({
            id: 'demo',
            untested: true,
            features: {
                live: { available: true, on: true },
                assets: { available: true, on: true },
            },
            games: [{ id: 'g', sources: [{ label: 'Steam copy', folder: '~/games/g' }] }],
        });
    });

    it("switching live reading off saves it and drops that plugin's memory sources", () => {
        const seen: GamePlugin[][] = [];
        const c = control({ onLiveSources: s => seen.push(s) });
        expect(c.setFeature('demo', 'live', false)).toBeNull();
        expect(seen.at(-1)).toEqual([]);
        expect(control().liveSources()).toEqual([]);
        expect(control().list()[0]?.features.live.on).toBe(false);
        expect(c.setFeature('nope', 'live', false)).toMatch(/no plugin/);
    });

    it('refuses a job from a folder it did not offer, or with map building off', () => {
        fs.mkdirSync(path.join(home, 'games/g'), { recursive: true });
        const c = control();
        expect(c.startJob('g', '/etc')).toMatch(/not offered/);
        expect(c.startJob('g', '~/missing/one')).toMatch(/not offered/);
        expect(c.startJob('other', '~/games/g')).toMatch(/nothing extracts/);
        c.setFeature('demo', 'assets', false);
        expect(c.startJob('g', '~/games/g')).toMatch(/switched off/);
    });

    it('serves the list to anyone on the page, but changes only with authorisation', async () => {
        const c = control();
        let authorised = false;
        const server = http.createServer((req, res) => {
            if (!c.handle(req, res, req.url ?? '/', () => authorised)) res.writeHead(404).end();
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        const url = (p: string) => `http://127.0.0.1:${port}${p}`;
        const post = (body: object) =>
            fetch(url('/api/plugins/feature'), { method: 'POST', body: JSON.stringify(body) });
        try {
            expect((await fetch(url('/api/plugins'))).status).toBe(200);
            expect((await post({ pluginId: 'demo', feature: 'live', on: false })).status).toBe(403);
            authorised = true;
            expect((await post({ pluginId: 'demo', feature: 'nonsense', on: false })).status).toBe(
                400,
            );
            expect((await post({ pluginId: 'demo', feature: 'live', on: false })).status).toBe(200);
            expect(c.list()[0]?.features.live.on).toBe(false);
        } finally {
            server.close();
        }
    });
});

describe('PluginControl after a reload', () => {
    it('lists the reloaded plugins, the hidden presets, and hands on the live sources', async () => {
        const seen: string[][] = [];
        const c = control({ onLiveSources: s => seen.push(s.map(p => p.gameId)) });
        const next = loaded();
        const hiddenManifest = PluginManifestSchema.parse({
            ...next.plugins[0]?.manifest,
            id: 'hid',
            name: 'Hidden preset',
        });
        c.setLoaded({ ...next, sources: [], hidden: [{ manifest: hiddenManifest, dir: '/p' }] });
        expect(seen).toEqual([[]]);
        const server = http.createServer((req, res) => {
            if (!c.handle(req, res, req.url ?? '/', () => true)) res.writeHead(404).end();
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as { port: number }).port;
        try {
            const body = PluginsResponseSchema.parse(
                await (await fetch(`http://127.0.0.1:${port}/api/plugins`)).json(),
            );
            expect(body.hidden).toEqual([{ id: 'hid', name: 'Hidden preset', version: '1.0.0' }]);
            expect(body.plugins[0]?.installed).toBeNull();
            expect(body.installError).toBeNull();
        } finally {
            server.close();
        }
    });
});

describe('PluginControl jobs', () => {
    it("hands the job its game's registry manifest, from the plugin that carries it", () => {
        fs.mkdirSync(path.join(home, 'games', 'g'), { recursive: true });
        const named: unknown[] = [];
        const c = new PluginControl({
            loaded: loaded(),
            settings: new PluginSettings(path.join(home, '.config')),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            startAssetJob: (_entry, job) => {
                named.push(job.namedInputs);
                return { done: new Promise(() => {}), cancel: () => {} };
            },
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/games/g')).toBeNull();
        expect(named).toEqual([
            [
                {
                    path: '/plugins/demo/registry/games/g/manifest.json',
                    name: 'registry/manifest.json',
                },
            ],
        ]);
        expect(registryInputsFor(new Map(), 'g')).toEqual([]);
    });

    it('tracks the assets being built right now, across builder threads', () => {
        fs.mkdirSync(path.join(home, 'games', 'g'), { recursive: true });
        const c = new PluginControl({
            loaded: loaded(),
            settings: new PluginSettings(path.join(home, '.config')),
            coreVersion: '2.0.0',
            entryFile: '/not-run-by-these-tests',
            localAssetsDir: path.join(home, 'local-assets'),
            onLiveSources: () => {},
            onAssetsUpdated: () => {},
            log: () => {},
            /* a job still running: two assets taken, one of them finished */
            startAssetJob: (_entry, _job, hooks) => {
                hooks.onEvent({ kind: 'listed', total: 3, notes: [] });
                hooks.onEvent({ kind: 'started', id: 'a', label: 'A' });
                hooks.onEvent({ kind: 'started', id: 'b', label: 'B' });
                /* review fix: two assets with one label; finishing one keeps the other */
                hooks.onEvent({ kind: 'started', id: 'b2', label: 'B' });
                hooks.onEvent({ kind: 'built', id: 'a', label: 'A', done: 1, total: 3 });
                hooks.onEvent({ kind: 'built', id: 'b', label: 'B', done: 2, total: 3 });
                return { done: new Promise(() => {}), cancel: () => {} };
            },
        });
        c.setFeature('demo', 'assets', true);
        expect(c.startJob('g', '~/games/g')).toBeNull();
        expect(c.currentJob()).toMatchObject({ done: 2, building: ['B'], current: 'B' });
    });

    /* Review fix: a failed after step was only logged, and the job showed "done". */
    it('fails the job when its after-assets step fails, still announcing what was built', async () => {
        const updated: string[] = [];
        const job = await finishedJob(
            control({
                after: () => Promise.reject(new Error('no source tree')),
                onAssetsUpdated: id => updated.push(id),
            }),
        );
        expect(job).toMatchObject({
            state: 'failed',
            error: /after-assets step failed: no source tree/,
        });
        expect(updated).toEqual(['g']);
    });

    it('runs the after step only when the job produced something, and announces its output', async () => {
        const after = vi.fn(() => Promise.resolve());
        const updated: string[] = [];
        const nothing = { built: 0, upToDate: 0, failed: 3, cancelled: false };
        expect(await finishedJob(control({ after, result: nothing }))).toMatchObject({
            state: 'done',
        });
        expect(after).not.toHaveBeenCalled();
        const upToDate = { built: 0, upToDate: 3, failed: 0, cancelled: false };
        await finishedJob(
            control({ after, result: upToDate, onAssetsUpdated: id => updated.push(id) }),
        );
        expect(after).toHaveBeenCalledOnce();
        expect(updated).toEqual(['g']);
    });
});

describe('folderInputs', () => {
    it("takes the folder's files and its named subfolders', skipping missing ones", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        fs.mkdirSync(path.join(dir, 'mods'));
        fs.mkdirSync(path.join(dir, 'saves'));
        for (const f of ['oot.o2r', 'mods/hd.o2r', 'saves/file1.sav'])
            fs.writeFileSync(path.join(dir, f), '');
        expect(folderInputs(dir, ['mods', 'gone']).map(f => path.relative(dir, f))).toEqual([
            path.join('mods', 'hd.o2r'),
            'oot.o2r',
        ]);
    });
});
