import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import {
    REGISTRY_INPUT_NAME,
    type GameFolderRoots,
    type JobStatus,
    type PluginManifest,
    type PluginsResponse,
    type PluginView,
} from '@gameslate/sdk';
import type { GamePlugin } from '@gameslate/sources';
import { downloadInputs, type DownloadCache } from './assets/downloads.js';
import { readMapsBuilt } from './assets/build-record.js';
import { runOutcome, type AssetJob, type JobEvent } from './assets/job.js';
import { MANIFEST } from './assets/writer.js';
import { startAssetJob, type RunningJob } from './assets/job-worker.js';
import { readRequestBody } from './boundaries.js';
import { CROSS_ORIGIN, fromOwnPage } from './access.js';
import { expandHome, inputFolderProblem, realFolder } from './game-folders.js';
import type { InstallRoutes } from './install/install-routes.js';
import type { PluginInstaller } from './install/installer.js';
import type { GameAssets, LoadedPlugins } from './plugin-loader.js';
import { PluginFeatureSchema, type PluginFeature, type PluginSettings } from './plugin-settings.js';
import type { Route } from './routes.js';

/*
 * The cog's Plugins section, served by the daemon: what's installed, each plugin's feature switches
 * (read the live game, build maps from game files), and extraction jobs, one at a time, in a
 * worker. Jobs read only from folders the plugin's manifest names and that exist, checked again as
 * game folders when a job starts (SETTINGS-43): the phone picks from those, never browses the PC,
 * plus the files the game declares as downloads, fetched by the core when the job starts. Plugins
 * added by URL (install/) are listed here too, with their source, updates and rollback; their
 * routes are install/install-routes.ts.
 */

const MAX_BODY_CHARS = 2000;
const MAX_FAILURES_SHOWN = 20;

const FeatureRequestSchema = z.object({
    pluginId: z.string(),
    feature: PluginFeatureSchema,
    on: z.boolean(),
});
const JobRequestSchema = z.object({ gameId: z.string(), folder: z.string() });

export interface PluginControlOptions {
    loaded: LoadedPlugins;
    settings: PluginSettings;
    coreVersion: string;
    /** the daemon's own entry file, which jobs run in a worker */
    entryFile: string;
    localAssetsDir: string;
    /** the memory sources the switches leave on, whenever they change */
    onLiveSources: (sources: GamePlugin[]) => void;
    /** a job wrote new assets for this game: screens reload them */
    onAssetsUpdated: (gameId: string) => void;
    log: (line: string) => void;
    /** runs a job (a worker thread; tests pass a stand-in) */
    startAssetJob?: typeof startAssetJob;
    /** fetches and keeps the games' declared downloads */
    downloads: Pick<DownloadCache, 'fileFor'>;
    /** the game folders on this PC, as a job starts (SETTINGS-40..43) */
    gameFolders: () => GameFolderRoots;
    /** plugins added by URL, and their routes (absent: the cog can't add plugins) */
    install?: { installer: PluginInstaller; routes: InstallRoutes };
}

/** A picked folder's files, and those of the subfolders its plugin names (missing ones skipped). */
export function folderInputs(dir: string, subfolders: readonly string[]): string[] {
    const filesIn = (d: string) =>
        fs.existsSync(d)
            ? fs
                  .readdirSync(d, { withFileTypes: true })
                  .filter(e => e.isFile())
                  .map(e => path.join(d, e.name))
            : [];
    return [dir, ...subfolders.map(s => path.join(dir, s))].flatMap(filesIn).sort();
}

const inHome = (folder: string): string => expandHome(folder, os.homedir());

type InputLocation = PluginManifest['games'][number]['inputs'][number];

/** Whether `folder` holds a file the location takes: any file, when it names no extensions. */
function holdsInputs(location: InputLocation, folder: string): boolean {
    const files = folderInputs(inHome(folder), location.subfolders ?? []);
    const takes = location.extensions;
    return takes
        ? files.some(f => takes.includes(path.extname(f).toLowerCase()))
        : files.length > 0;
}

/**
 * The folders to offer for one input location: those that exist and hold a file it takes, or,
 * when none does (no files added yet), every one that exists, so a build can say what's missing.
 */
export function offeredFolders(location: InputLocation): string[] {
    const existing = location.folders.filter(f => fs.existsSync(inHome(f)));
    const holding = existing.filter(f => holdsInputs(location, f));
    return holding.length > 0 ? holding : existing;
}

/** The game's registry manifest as an extraction input, when its plugin carries one: renders
 * must line up with the maps and pins the web app shows. */
export function registryInputsFor(
    registry: ReadonlyMap<string, string>,
    gameId: string,
): Array<{ path: string; name: string }> {
    const root = registry.get(gameId);
    return root
        ? [
              {
                  path: path.join(root, 'games', gameId, 'manifest.json'),
                  name: REGISTRY_INPUT_NAME,
              },
          ]
        : [];
}

/** An extraction job for one game, as the cog and `extract-assets` both start it. */
export function assetJobFor(o: {
    coreVersion: string;
    gameId: string;
    assets: GameAssets;
    registry: ReadonlyMap<string, string>;
    from: Pick<AssetJob, 'inputs' | 'inputRoot' | 'pick' | 'partial'>;
    downloaded: ReadonlyArray<{ path: string; name: string }>;
    outDir: string;
}): AssetJob {
    return {
        coreVersion: o.coreVersion,
        pluginId: o.assets.pluginId,
        gameId: o.gameId,
        code: o.assets.code,
        wasm: o.assets.wasm,
        pinCategories: o.assets.pinCategories,
        ...o.from,
        namedInputs: [...registryInputsFor(o.registry, o.gameId), ...o.downloaded],
        outDir: o.outDir,
    };
}

/** An offered folder's real path (links followed) and files, or why a job may not read it. */
export function readableInputs(
    folder: string,
    location: InputLocation,
    roots: GameFolderRoots,
): { dir: string; inputs: string[] } | string {
    const problem = inputFolderProblem(folder, location.subfolders ?? [], roots);
    if (problem) return problem;
    const dir = realFolder(expandHome(folder, roots.home));
    return { dir, inputs: folderInputs(dir, location.subfolders ?? []) };
}

/** The first folder the plugin's manifest offers for a game that exists here, with its files;
 * why it may not be read; or null when none exists. */
export function offeredInputs(
    game: PluginManifest['games'][number],
    roots: GameFolderRoots,
): { dir: string; inputs: string[] } | string | null {
    for (const location of game.inputs) {
        const [folder] = offeredFolders(location);
        if (folder) return readableInputs(folder, location, roots);
    }
    return null;
}

/** The job being run: its status, and its worker once its downloads are in. */
interface ActiveJob {
    status: JobStatus;
    running: RunningJob | null;
    /** cancelled before its worker started (while fetching its downloads) */
    cancelled: boolean;
}

/* the extracted locations manifest as written, or null before any */
function localManifestText(outDir: string): string | null {
    const file = path.join(outDir, MANIFEST);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/* the notices a plugin build copies beside its code (packages/sdk/build/build-plugin.mjs) */
const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

function replyNoStore(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

export class PluginControl {
    private job: ActiveJob | null = null;
    private nextJobId = 1;
    private loaded: LoadedPlugins;

    constructor(private readonly opts: PluginControlOptions) {
        this.loaded = opts.loaded;
    }

    /** The plugins loaded again (an install, update, rollback or removal). */
    setLoaded(loaded: LoadedPlugins): void {
        this.loaded = loaded;
        this.opts.onLiveSources(this.liveSources());
    }

    manifests(): LoadedPlugins['plugins'] {
        return this.loaded.plugins;
    }

    loadedPlugins(): LoadedPlugins {
        return this.loaded;
    }

    /** The memory sources whose plugin has live reading switched on. */
    liveSources(): GamePlugin[] {
        return this.loaded.sources.filter(s => {
            const owner = this.ownerOf(s.gameId);
            return owner ? this.opts.settings.isOn(owner.id, 'live') : false;
        });
    }

    list(): PluginView[] {
        const { loaded } = this;
        const { settings } = this.opts;
        return loaded.plugins.map(({ manifest, dir }) => {
            const ids = new Set(manifest.games.map(g => g.id));
            const hasAssets = manifest.games.some(g => loaded.assets.has(g.id));
            return {
                id: manifest.id,
                name: manifest.name,
                version: manifest.version,
                untested: !manifest.testedWith.includes(this.opts.coreVersion),
                installed: this.opts.install?.installer.info(manifest.id, dir) ?? null,
                notices: fs.existsSync(path.join(dir, NOTICES_FILE)),
                features: {
                    live: {
                        available: loaded.sources.some(s => ids.has(s.gameId)),
                        on: settings.isOn(manifest.id, 'live'),
                    },
                    assets: { available: hasAssets, on: settings.isOn(manifest.id, 'assets') },
                },
                games: manifest.games.map(g => ({
                    id: g.id,
                    title: g.title,
                    sources: loaded.assets.has(g.id) ? this.sourcesFor(g) : [],
                    maps: readMapsBuilt(path.join(this.opts.localAssetsDir, g.id)),
                })),
            };
        });
    }

    currentJob(): JobStatus | null {
        return this.job?.status ?? null;
    }

    setFeature(pluginId: string, feature: PluginFeature, on: boolean): string | null {
        if (!this.loaded.plugins.some(p => p.manifest.id === pluginId)) {
            return `no plugin ${pluginId}`;
        }
        this.opts.settings.set(pluginId, feature, on);
        if (feature === 'live') this.opts.onLiveSources(this.liveSources());
        return null;
    }

    /** Starts building `gameId`'s assets from one of its offered folders; a reason if it can't. */
    startJob(gameId: string, folder: string): string | null {
        if (this.job?.status.state === 'running') return 'a job is already running';
        const assets = this.loaded.assets.get(gameId);
        const owner = this.ownerOf(gameId);
        if (!assets || !owner) return `nothing extracts assets for ${gameId}`;
        if (!this.opts.settings.isOn(owner.id, 'assets')) return 'map building is switched off';
        const game = owner.games.find(g => g.id === gameId);
        if (!game) return `nothing extracts assets for ${gameId}`;
        const location = game.inputs.find(i => i.folders.includes(folder));
        if (!location || !this.sourcesFor(game).some(s => s.folder === folder))
            return 'that folder is not offered';
        const readable = readableInputs(folder, location, this.opts.gameFolders());
        if (typeof readable === 'string') return readable;
        const { dir, inputs } = readable;
        const status: JobStatus = {
            id: this.nextJobId++,
            gameId,
            folder,
            state: 'running',
            total: 0,
            done: 0,
            built: 0,
            upToDate: 0,
            failed: 0,
            notes: [],
            failures: [],
        };
        const job: ActiveJob = { status, running: null, cancelled: false };
        this.job = job;
        const spec = assetJobFor({
            coreVersion: this.opts.coreVersion,
            gameId,
            assets,
            registry: this.loaded.registry,
            from: { inputs, inputRoot: dir, pick: 'folder', partial: location.partial },
            /* fetched once the job starts (runJob) */
            downloaded: [],
            outDir: path.join(this.opts.localAssetsDir, gameId),
        });
        void this.runJob(job, game.downloads, spec).catch((e: unknown) => {
            /* a fetch cancelled meanwhile ends as the player asked, whatever it failed with */
            status.state = job.cancelled ? 'cancelled' : 'failed';
            status.error = e instanceof Error ? e.message : String(e);
        });
        return null;
    }

    /* Fetches the game's downloads (only now, when a job needs them), then runs the job. */
    private async runJob(
        job: ActiveJob,
        downloads: PluginManifest['games'][number]['downloads'],
        spec: AssetJob,
    ): Promise<void> {
        const { status } = job;
        const fetched = await downloadInputs(this.opts.downloads, downloads, () => job.cancelled);
        const manifestBefore = localManifestText(spec.outDir);
        if (job.cancelled) {
            status.state = 'cancelled';
            return;
        }
        const start = this.opts.startAssetJob ?? startAssetJob;
        job.running = start(
            this.opts.entryFile,
            { ...spec, namedInputs: [...(spec.namedInputs ?? []), ...fetched] },
            { onEvent: e => this.onEvent(status, e), log: this.opts.log },
        );
        const result = await job.running.done;
        delete status.current;
        delete status.building;
        /* a run that built nothing may still rewrite the locations (a dropped asset's leave) */
        if (result.built > 0 || localManifestText(spec.outDir) !== manifestBefore)
            this.opts.onAssetsUpdated(spec.gameId);
        /* the plugin author's to fix, not the player's: the map is written and the pins draw */
        for (const u of result.undeclaredPinCategories) this.opts.log(`pin category: ${u.line}`);
        status.state = runOutcome(result);
    }

    cancelJob(): void {
        if (this.job?.status.state !== 'running') return;
        this.job.cancelled = true;
        this.job.running?.cancel();
    }

    /** The cog's plugin and job routes, and those for plugins added by URL when the cog can add
     * them. */
    routes(): Route[] {
        const posts: Record<string, (body: unknown) => string | null> = {
            '/api/plugins/feature': body => {
                const r = FeatureRequestSchema.parse(body);
                return this.setFeature(r.pluginId, r.feature, r.on);
            },
            '/api/jobs/start': body => {
                const r = JobRequestSchema.parse(body);
                return this.startJob(r.gameId, r.folder);
            },
            '/api/jobs/cancel': () => {
                this.cancelJob();
                return null;
            },
        };
        return [
            {
                method: 'GET',
                path: '/api/plugins',
                handle: (_req, res) => replyNoStore(res, 200, this.listing()),
            },
            {
                /* a plugin's third-party notices, for Settings → About (SETTINGS-20) */
                method: 'GET',
                path: '/api/plugin-notices/',
                prefix: true,
                handle: (_req, res, rest) => this.serveNotices(res, rest),
            },
            ...(this.opts.install?.routes.routes() ?? []),
            ...Object.entries(posts).map(([pathname, post]): Route => ({
                method: 'POST',
                path: pathname,
                handle: (req, res) => this.answerPost(req, res, post),
            })),
        ];
    }

    /* only a loaded plugin's own file: the id is matched, never joined into a path */
    private serveNotices(res: http.ServerResponse, rawId: string): void {
        const entry = this.loaded.plugins.find(p => encodeURIComponent(p.manifest.id) === rawId);
        const file = entry ? path.join(entry.dir, NOTICES_FILE) : null;
        if (!file || !fs.existsSync(file)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
        }
        res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-cache',
        });
        res.end(fs.readFileSync(file, 'utf8'));
    }

    /* `paired` is for a tab opened before 2026-12-12, whose app requires it to read the list:
     * remove it in the release after the one that dropped pairing (by then such tabs have
     * reloaded). The current app ignores it. */
    private listing(): PluginsResponse & { paired: true } {
        return {
            paired: true,
            plugins: this.list(),
            job: this.currentJob(),
            hidden: this.loaded.hidden.map(({ manifest: m }) => ({
                id: m.id,
                name: m.name,
                version: m.version,
            })),
            refused: this.loaded.refused,
            installError: this.opts.install?.installer.damaged ?? null,
        };
    }

    private answerPost(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        post: (body: unknown) => string | null,
    ): void {
        if (!fromOwnPage(req)) {
            replyNoStore(res, 403, { error: CROSS_ORIGIN });
            return;
        }
        void readRequestBody(req, MAX_BODY_CHARS).then(body => {
            if (body.kind === 'too-large') return replyNoStore(res, 413, { error: 'too large' });
            try {
                const problem = post(body.text ? JSON.parse(body.text) : {});
                replyNoStore(
                    res,
                    problem ? 409 : 200,
                    problem ? { error: problem } : { job: this.currentJob() },
                );
            } catch (e) {
                replyNoStore(res, 400, { error: e instanceof Error ? e.message : String(e) });
            }
        });
    }

    private onEvent(status: JobStatus, e: JobEvent): void {
        if (e.kind === 'listed') {
            status.total = e.total;
            status.notes = e.notes;
            return;
        }
        if (e.kind === 'started') {
            status.building = [...(status.building ?? []), e.label];
            return;
        }
        /* only this asset: another one with the same label may still be building */
        const at = status.building?.indexOf(e.label) ?? -1;
        if (at >= 0) status.building?.splice(at, 1);
        status.done = e.done;
        status.current = e.label;
        if (e.kind === 'built') status.built++;
        else if (e.kind === 'upToDate') status.upToDate++;
        else {
            status.failed++;
            if (status.failures.length < MAX_FAILURES_SHOWN) {
                status.failures.push({ label: e.label, error: e.error });
            }
        }
    }

    private ownerOf(gameId: string): PluginManifest | undefined {
        return this.loaded.plugins.find(p => p.manifest.games.some(g => g.id === gameId))?.manifest;
    }

    private sourcesFor(
        game: PluginManifest['games'][number],
    ): PluginView['games'][number]['sources'] {
        /* a folder can exist and hold none of the game's files (EmuDeck's placeholder folders):
         * it's offered only while no other folder holds any (offeredFolders) */
        return game.inputs.flatMap(input =>
            offeredFolders(input).map(folder => ({ label: input.label, folder })),
        );
    }
}
