import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { JobStatus, PluginManifest, PluginView } from '@gameslate/sdk';
import type { GamePlugin } from '@gameslate/sources';
import type { JobEvent } from './assets/job.js';
import { startAssetJob, type RunningJob } from './assets/job-worker.js';
import { readRequestBody } from './boundaries.js';
import type { LoadedPlugins } from './plugin-loader.js';
import { PluginFeatureSchema, type PluginFeature, type PluginSettings } from './plugin-settings.js';

/*
 * The cog's Plugins section, served by the daemon: what's installed, each plugin's feature switches
 * (read the live game, build maps from game files), and extraction jobs, one at a time, in a
 * worker. Jobs read only from folders the plugin's manifest names and that exist: the phone picks
 * from those, never browses the PC.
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
    /** the registry (community map data): each game's manifest is an input to its extraction */
    registryDir?: string;
    /** the memory sources the switches leave on, whenever they change */
    onLiveSources: (sources: GamePlugin[]) => void;
    /** a job wrote new assets for this game: screens reload them */
    onAssetsUpdated: (gameId: string) => void;
    log: (line: string) => void;
    /** runs a job (a worker thread; tests pass a stand-in) */
    startAssetJob?: typeof startAssetJob;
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

const expandHome = (folder: string): string => path.join(os.homedir(), folder.slice(2));

/** The game's registry manifest as an extraction input, when there is one: renders must line up
 * with the maps and pins the web app shows. */
export function registryInputsFor(
    registryDir: string | undefined,
    gameId: string,
): Array<{ path: string; name: string }> {
    const file = registryDir ? path.join(registryDir, 'games', gameId, 'manifest.json') : null;
    return file && fs.existsSync(file) ? [{ path: file, name: 'registry/manifest.json' }] : [];
}

/** The first folder the plugin's manifest offers for a game that exists here, with its files. */
export function offeredInputs(
    game: PluginManifest['games'][number],
): { dir: string; inputs: string[] } | null {
    for (const location of game.inputs) {
        const folder = location.folders.find(f => fs.existsSync(expandHome(f)));
        if (folder) {
            const dir = expandHome(folder);
            return { dir, inputs: folderInputs(dir, location.subfolders ?? []) };
        }
    }
    return null;
}

export class PluginControl {
    private job: { status: JobStatus; running: RunningJob | null } | null = null;
    private nextJobId = 1;

    constructor(private readonly opts: PluginControlOptions) {}

    /** The memory sources whose plugin has live reading switched on. */
    liveSources(): GamePlugin[] {
        return this.opts.loaded.sources.filter(s => {
            const owner = this.ownerOf(s.gameId);
            return owner ? this.opts.settings.isOn(owner.id, 'live') : false;
        });
    }

    list(): PluginView[] {
        const { loaded, settings } = this.opts;
        return loaded.plugins.map(({ manifest }) => {
            const ids = new Set(manifest.games.map(g => g.id));
            const hasAssets = manifest.games.some(g => loaded.assets.has(g.id));
            return {
                id: manifest.id,
                name: manifest.name,
                version: manifest.version,
                untested: !manifest.testedWith.includes(this.opts.coreVersion),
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
                })),
            };
        });
    }

    currentJob(): JobStatus | null {
        return this.job?.status ?? null;
    }

    setFeature(pluginId: string, feature: PluginFeature, on: boolean): string | null {
        if (!this.opts.loaded.plugins.some(p => p.manifest.id === pluginId)) {
            return `no plugin ${pluginId}`;
        }
        this.opts.settings.set(pluginId, feature, on);
        if (feature === 'live') this.opts.onLiveSources(this.liveSources());
        return null;
    }

    /** Starts building `gameId`'s assets from one of its offered folders; a reason if it can't. */
    startJob(gameId: string, folder: string): string | null {
        if (this.job?.status.state === 'running') return 'a job is already running';
        const assets = this.opts.loaded.assets.get(gameId);
        const owner = this.ownerOf(gameId);
        if (!assets || !owner) return `nothing extracts assets for ${gameId}`;
        if (!this.opts.settings.isOn(owner.id, 'assets')) return 'map building is switched off';
        const game = owner.games.find(g => g.id === gameId);
        const offered = game ? this.sourcesFor(game) : [];
        if (!offered.some(s => s.folder === folder)) return 'that folder is not offered';
        const dir = expandHome(folder);
        const location = game?.inputs.find(i => i.folders.includes(folder));
        const inputs = folderInputs(dir, location?.subfolders ?? []);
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
        const start = this.opts.startAssetJob ?? startAssetJob;
        const running = start(
            this.opts.entryFile,
            {
                coreVersion: this.opts.coreVersion,
                pluginId: owner.id,
                gameId,
                code: assets.code,
                inputRoot: dir,
                namedInputs: registryInputsFor(this.opts.registryDir, gameId),
                inputs,
                pick: 'folder',
                outDir: path.join(this.opts.localAssetsDir, gameId),
            },
            { onEvent: e => this.onEvent(status, e), log: this.opts.log },
        );
        this.job = { status, running };
        const outDir = path.join(this.opts.localAssetsDir, gameId);
        void running.done
            .then(async result => {
                delete status.current;
                delete status.building;
                if (result.built > 0) this.opts.onAssetsUpdated(gameId);
                if (result.cancelled) {
                    status.state = 'cancelled';
                    return;
                }
                /* as the CLI does: the after step runs when the job produced something */
                if (result.built + result.upToDate > 0 && (await this.afterAssets(gameId, outDir)))
                    this.opts.onAssetsUpdated(gameId);
                status.state = 'done';
            })
            .catch((e: unknown) => {
                status.state = 'failed';
                status.error = e instanceof Error ? e.message : String(e);
            });
        return null;
    }

    cancelJob(): void {
        if (this.job?.status.state === 'running') this.job.running?.cancel();
    }

    /** Handles the plugin and job routes; false when the path isn't one of them. */
    handle(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        pathname: string,
        authorized: () => boolean,
    ): boolean {
        const reply = (status: number, body: unknown) => {
            res.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(body));
        };
        if (pathname === '/api/plugins' && req.method === 'GET') {
            reply(200, { plugins: this.list(), job: this.currentJob() });
            return true;
        }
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
        const post = posts[pathname];
        if (!post || req.method !== 'POST') return false;
        if (!authorized()) {
            reply(403, { error: 'Forbidden' });
            return true;
        }
        void readRequestBody(req, MAX_BODY_CHARS).then(body => {
            if (body.kind === 'too-large') return reply(413, { error: 'too large' });
            try {
                const problem = post(body.text ? JSON.parse(body.text) : {});
                reply(
                    problem ? 409 : 200,
                    problem ? { error: problem } : { job: this.currentJob() },
                );
            } catch (e) {
                reply(400, { error: e instanceof Error ? e.message : String(e) });
            }
        });
        return true;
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
        return this.opts.loaded.plugins.find(p => p.manifest.games.some(g => g.id === gameId))
            ?.manifest;
    }

    /* A game's after-assets step (its plugin's, unsandboxed): whether it ran. A failure fails
     * the job, so the phone doesn't show success while serving the old step's output. */
    private async afterAssets(gameId: string, outDir: string): Promise<boolean> {
        const step = this.opts.loaded.afterAssets.get(gameId);
        if (!step) return false;
        try {
            await step({ outDir });
            return true;
        } catch (e) {
            throw new Error(
                `the after-assets step failed: ${e instanceof Error ? e.message : String(e)}`,
            );
        }
    }

    private sourcesFor(
        game: PluginManifest['games'][number],
    ): PluginView['games'][number]['sources'] {
        return game.inputs.flatMap(input =>
            input.folders
                .filter(folder => fs.existsSync(expandHome(folder)))
                .slice(0, 1)
                .map(folder => ({ label: input.label, folder })),
        );
    }
}
