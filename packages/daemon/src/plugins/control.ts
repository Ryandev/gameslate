import type http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import {
    FileGrantSchema,
    MAX_FILE_GRANTS,
    type FileGrant,
    type JobStatus,
    type MapsBuilt,
    type PluginManifest,
    type PluginsResponse,
    type PluginView,
} from '@mabelguide/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { downloadInputs, type DownloadCache } from '../assets/downloads.js';
import { mapsShown, readMapsBuilt } from '../assets/build-record.js';
import type { AssetJob, JobEvent } from '../assets/job.js';
import { announcesAssets, hasMaps } from '../assets/job-format.js';
import { applyJobEvent, endStatus, jobFailureWords, sayLeftOut } from './job-status.js';
import { startAssetJob } from '../assets/job-worker.js';
import { DeleteClaims } from './delete-claims.js';
import type { ActiveJob } from './active-job.js';
import { startingAt, tellGameStopped, tellPlace } from '../assets/job-priority.js';
import { abortedBody, readRequestBody } from '../config/boundaries.js';
import { CROSS_ORIGIN, fromOwnPage } from '../network/access.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import type { RunningFolders } from '../game-folders/running-folders.js';
import { jobInputsFor } from '../game-folders/agreed-folders.js';
import { askOf, listingRoute, pluginsListing } from './plugins-listing.js';
import { listedFrom, lookForListing, type ListingLook } from './listing-look.js';
import { diskOnThisThread, ListingLooks, type ListingDisk } from './listing-looks.js';
import { REVIEW_FIRST, type FileGrants } from './file-grants.js';
import type { InstallRoutes } from '../install/install-routes.js';
import type { PluginInstaller } from '../install/installer.js';
import type { LoadedPlugins } from './loader.js';
import { PluginFeatureSchema, type PluginFeature } from './settings.js';
import { PermissionWriter } from '../attach/permission-writes.js';
import * as perm from './permission-host.js';
import { mapsHeldFor, type ReadingBlocks } from '../attach/reading-blocks.js';
import { pluginViewOf } from './plugin-view.js';
import { blockPosts } from '../attach/block-posts.js';
import { SourceGate } from '../attach/source-gate.js';
import type { ReadingSource } from '../attach/reading-view.js';
import { replyNoStore } from '../http/reply-no-store.js';
import type { Route } from '../http/routes.js';
import { sendNotices } from './notices.js';
import type { ConsentDesk } from '../attach/consent-desk.js';
import type { ReadingConsents } from '../attach/reading-consents.js';
import { consentPosts, consentRoutes } from '../attach/consent-posts.js';

/*
 * The cog's Plugins section, served by the daemon: what's installed, each plugin's feature switches
 * (read the live game, build maps from game files), and extraction jobs, one at a time, in a
 * worker. Jobs read only from folders the plugin's manifest names and that exist, checked again as
 * game folders when a job starts (SETTINGS-43): the phone picks from those, never browses the PC,
 * plus the files the game declares as downloads, fetched by the core when the job starts. Plugins
 * added by URL (install/) are listed here too, with their source and updates; their
 * routes are install/install-routes.ts.
 */

/* the largest yes: every pair a manifest may make (the contract caps them), well under a body
 * this size; the other routes' bodies are short */
const MAX_BODY_CHARS = 2000;
const MAX_ACCEPT_BODY_CHARS = 200_000;

export const FeatureRequestSchema = z.object({
    pluginId: z.string(),
    feature: PluginFeatureSchema,
    on: z.boolean(),
});
export const JobRequestSchema = z.object({ gameId: z.string(), folder: z.string() });
export const AcceptFilesSchema = z.object({
    pluginId: z.string(),
    grants: z.array(FileGrantSchema).max(MAX_FILE_GRANTS),
    /** the game the question was asked for: only its "agree again" mark is cleared (SETTINGS-292) */
    gameId: z.string().min(1).max(200).optional(),
});

export interface PluginControlOptions {
    loaded: LoadedPlugins;
    coreVersion: string;
    /** the daemon's own entry file, which jobs run in a worker */
    entryFile: string;
    localAssetsDir: string;
    /** the memory sources the switches leave on, whenever they change */
    onLiveSources: (sources: PinnedSource[], blocked: PinnedSource[]) => void;
    /** a job wrote new assets for this game: screens reload them */
    onAssetsUpdated: (gameId: string) => void;
    /** the place the player is in now in this game, if it's the one read: built first (MAP-51) */
    currentLocation?: (gameId: string) => string | null;
    log: (line: string) => void;
    /** runs a job (a worker thread; tests pass a stand-in) */
    startAssetJob?: typeof startAssetJob;
    /** fetches and keeps the games' declared downloads */
    downloads: Pick<DownloadCache, 'fileFor'>;
    /** the game folders on this PC, as a job starts (SETTINGS-40..43) */
    gameFolders: () => PcGameFolders;
    /** the agreed-folders record `gameFolders()` carries, held once: the gate asks it at every
     * poll and must not look the folders up each time (SETTINGS-367) */
    runningFolders?: Pick<RunningFolders, 'problem'>;
    /** asks the system again where the player's own files are, before a build (FILES-19) */
    refreshFolders: () => Promise<void>;
    /** the files the player let each plugin read (FILES-07) */
    fileGrants: FileGrants;
    /** what the readers are reading now, and the game whose state is arriving (SETTINGS-71) */
    reading: () => ReadingSource;
    /** what the player blocked Mabel from reading (SETTINGS-73..79) */
    blocks: ReadingBlocks;
    /** the first-time read prompt (SETTINGS-107..113); absent: no answer route, nothing asked */
    consent?: ConsentDesk;
    /** the answers file, for a control with no desk (the launch wrapper's): it reads it itself, so
     * a damaged file stops it as it stops the daemon (SETTINGS-290, 296) */
    consents?: Pick<ReadingConsents, 'now'>;
    /** TESTS ONLY: a control with no desk may start builds by itself. The daemon always has a desk;
     * without this a missing one is a refusal, never a yes (SETTINGS-288). */
    buildsWithoutDesk?: boolean;
    /** the player's Not now to the first-run build question (FIRSTRUN-12) */
    buildQuestion?: BuildQuestion;
    /** plugins added by URL, and their routes (absent: the cog can't add plugins) */
    install?: { installer: PluginInstaller; routes: InstallRoutes };
    /** who looks at the disk for the plugin list (SETTINGS-851): the daemon's looks on a thread of
     * its own; absent, on this one, which only a test or a command with no pages may do */
    listingDisk?: ListingDisk;
    /** the clock the looks are kept by; tests pass one of their own */
    listingClock?: () => number;
}

import type { BuildQuestion } from './build-question.js';
import { assetJobFor, keepOutcome, startedStatus } from '../assets/job-spec.js';
import { foundFolderPosts } from './found-folders.js';
export { assetJobFor, registryInputsFor } from '../assets/job-spec.js';

const unkeptKey = (gameId: string, sha256: string) => `${gameId}\n${sha256}`;

export class PluginControl {
    private job: ActiveJob | null = null;
    private nextJobId = 1;
    private loaded: LoadedPlugins;
    /** told whenever a job has ended, whatever its outcome (the one game waiting for it, MAP-86) */
    onJobEnd: (() => void) | null = null;
    /* games whose cancelled or failed end could not be written to disk (a read-only maps folder),
     * by asset code: still the player's no until Mabel next runs (MAP-105) */
    private readonly unkeptOutcomes = new Set<string>();
    /** the games whose maps are being deleted: `startJob` refuses them (SETTINGS-714) */
    readonly deleting = new DeleteClaims(() => this.looks.invalidate());
    /* what the disk said for the plugin list, shared by the pages that ask (SETTINGS-642);
     * forgotten at each change that could alter it (SETTINGS-643) */
    readonly looks: ListingLooks;

    /** The one way a permission changes (SETTINGS-260): every route ends in it. */
    readonly permissions: PermissionWriter;

    constructor(readonly opts: PluginControlOptions) {
        this.loaded = opts.loaded;
        const disk = opts.listingDisk ?? diskOnThisThread(opts.gameFolders, opts.log);
        this.looks = new ListingLooks(disk, opts.listingClock);
        opts.buildQuestion?.offeredBy(e => this.ownerOf(e.gameId)?.id === e.pluginId);
        this.permissions = new PermissionWriter(perm.permissionHostOf(this));
        perm.reconcilePermissions(this);
    }

    /** Whether an answer posted to its routes reaches `desk` (SETTINGS-107). */
    answersAt = (desk: ConsentDesk): boolean => this.opts.consent === desk;

    /** The plugins loaded again (an install, update or removal). */
    setLoaded(loaded: LoadedPlugins): void {
        this.loaded = loaded;
        this.looks.invalidate();
        perm.reconcilePermissions(this);
        this.opts.consent?.refresh();
        this.opts.onLiveSources(this.liveSources(), this.blockedSources());
    }

    /** the game folders on this PC now (the first-time prompt judges a program's file by them) */
    pcFolders(): PcGameFolders {
        return this.opts.gameFolders();
    }

    manifests(): LoadedPlugins['plugins'] {
        return this.loaded.plugins;
    }

    loadedPlugins(): LoadedPlugins {
        return this.loaded;
    }

    /** The memory sources whose plugin has live reading switched on, and not blocked. */
    liveSources(): PinnedSource[] {
        return this.gate().live();
    }

    /** The sources left out because the player blocked their game, or all of them while the
     * block file can't be used (SETTINGS-73, 78): the screens say why they aren't read. */
    blockedSources(): PinnedSource[] {
        return this.gate().blocked();
    }

    /** Whether the game's status is Blocked now: the one question every builder asks (SETTINGS-296). */
    gameBlocked = (gameId: string): boolean => perm.gameIsBlocked(this, gameId);

    /** Whether the game may not be read live now: asked by every live reader, the launch wrapper's
     * gate and the daemon's ingest included (SETTINGS-296). */
    liveRefused = (gameId: string): boolean => this.gate().liveRefused(gameId);

    /** Which sources may read, and the titles the screens name them by (SETTINGS-73, 74). */
    gate(): SourceGate {
        return new SourceGate(this.loaded, this.opts.blocks, () => perm.damagedFileOf(this));
    }

    /** The plugins as the list shows them, the disk looked at now, on this thread: never for a
     * page (its list waits for `looks`, SETTINGS-851). */
    list(pc: PcGameFolders = this.opts.gameFolders(), paired = false): PluginView[] {
        return this.listed(this.lookNow(pc), paired);
    }

    private lookNow(pc: PcGameFolders): ListingLook {
        return listedFrom(lookForListing(pc, askOf(this), this.opts.log), pc);
    }

    /** The plugins, from a look at the disk already made. */
    listed(look: ListingLook, paired: boolean, blocks = this.opts.blocks.now()): PluginView[] {
        const view = { ...this.opts, loaded: this.loaded, blocks, control: this, look };
        return this.loaded.plugins.map(entry => pluginViewOf(view, entry, paired));
    }

    /* whether the game's maps are built, and by its plugin's asset code as installed now */
    mapsBuilt(gameId: string): MapsBuilt {
        const installed = this.loaded.assets.get(gameId)?.assetCode ?? null;
        return readMapsBuilt(path.join(this.opts.localAssetsDir, gameId), installed);
    }

    /** Why the plugin's asset code may not read files yet, or null (FILES-07, 09). With `gameId`, a
     * game whose permissions were removed asks again too (SETTINGS-276). */
    filesProblem(manifest: PluginManifest, gameId?: string): string | null {
        const found = this.opts.fileGrants.findUnaccepted(manifest);
        if (found.kind === 'problem') return found.reason;
        if (found.grants.length > 0) return REVIEW_FIRST;
        const now = this.opts.blocks.now();
        if (now.kind === 'problem') return now.reason;
        return gameId !== undefined && now.filesAgain.has(gameId)
            ? perm.filesAgainQuestion(manifest, gameId)
            : null;
    }

    /** Whether the game's maps are held: its own "build no maps" (SETTINGS-670), or its plugin's old
     * maps switch, its folders not yet written (SETTINGS-270): no map is built then. A file that can't be read is said by the checks after this one. */
    mapsHeld(of: { pluginId: string; gameId: string }): boolean {
        const now = this.opts.blocks.now();
        return now.kind === 'ok' && mapsHeldFor(now, of.pluginId, of.gameId);
    }

    /** Records the grants the page showed for a loaded or hidden plugin (FILES-08, 11). */
    acceptFiles(pluginId: string, shown: readonly FileGrant[], gameId?: string): string | null {
        return perm.acceptFiles(this, { pluginId, shown, gameId });
    }

    currentJob(): JobStatus | null {
        return this.job?.status ?? null;
    }

    /** Whether `gameId`'s maps are being built here now. */
    isBuilding(gameId: string): boolean {
        const status = this.currentJob();
        return status?.state === 'running' && status.gameId === gameId;
    }

    setFeature(pluginId: string, feature: PluginFeature, on: boolean): string | null {
        return perm.setPluginFeature(this, pluginId, feature, on);
    }

    /** Blocks or allows reading a game (SETTINGS-73): every reader is told at once. */
    setGameBlocked(gameId: string, blocked: boolean): string | null {
        return this.permissions.setRead(gameId, !blocked);
    }

    /** Blocks or allows building maps from a folder the cog offers (SETTINGS-76). */
    setFolderBlocked(folder: string, blocked: boolean): string | null {
        const offered = this.gate().offersFolder(folder, this.opts.gameFolders());
        return this.permissions.setFolderNamed(folder, blocked, offered);
    }

    /** Starts building `gameId`'s assets from one of its offered folders; a reason if it can't.
     * `how` 'launch': the PC's own start (MAP-80). */
    startJob(gameId: string, folder: string, how: 'player' | 'launch' = 'player'): string | null {
        if (this.job?.status.state === 'running') return 'a job is already running';
        if (this.deleting.has(gameId)) return 'the maps for that game are being deleted';
        const assets = this.loaded.assets.get(gameId);
        const owner = this.ownerOf(gameId);
        if (!assets || !owner) return `nothing extracts assets for ${gameId}`;
        const pc = this.opts.gameFolders();
        const refused = perm.startRefusal(this, { owner, gameId, folder, how });
        if (refused !== null) return refused;
        const game = owner.games.find(g => g.id === gameId);
        if (!game) return `nothing extracts assets for ${gameId}`;
        if (pc.buildFoldersProblem !== null) return pc.buildFoldersProblem;
        const all = jobInputsFor(game, folder, pc, owner.id);
        if (typeof all === 'string') return all;
        /* the files in a folder switched off inside this one are not handed over (FILES-43) */
        const read = this.opts.blocks.withoutOff(all, pc);
        if (typeof read === 'string') return read;
        const { location, dir, inputs, checkedDirs } = read;
        const status = startedStatus(this.nextJobId++, gameId, folder);
        const job: ActiveJob = {
            status,
            running: null,
            cancelled: false,
            leftOut: read.leftOut,
        };
        this.job = job;
        const spec = assetJobFor({
            coreVersion: this.opts.coreVersion,
            gameId,
            assets,
            registry: this.loaded.registry,
            from: {
                inputs,
                inputRoot: dir,
                checkedDirs,
                pick: 'folder',
                partial: location.partial,
            },
            /* fetched once the job starts (runJob) */
            downloaded: [],
            outDir: path.join(this.opts.localAssetsDir, gameId),
            firstLocation: this.liveLocation(gameId),
        });
        status.earlierMaps = hasMaps(spec.outDir);
        /* beside a running game, the build takes one thread's half (MAP-86) */
        if (how === 'launch' || this.liveLocation(gameId) !== null) spec.gentle = true;
        status.gentle = spec.gentle;
        void this.runJob(job, game.downloads, spec, game.title)
            .catch((e: unknown) => {
                /* a fetch cancelled meanwhile ends as the player asked, whatever it failed with */
                status.state = job.cancelled ? 'cancelled' : 'failed';
                status.error = jobFailureWords(e, game.title);
            })
            .finally(() => {
                if (job.leftOut) sayLeftOut(status, game.title);
                if (keepOutcome(spec, status.state, this.opts.log) === 'not kept')
                    this.unkeptOutcomes.add(unkeptKey(gameId, spec.assetCode.sha256));
                /* the finished build shows in the next list (SETTINGS-643) */
                this.looks.invalidate();
                this.onJobEnd?.();
            });
        return null;
    }

    /* Fetches the game's downloads (only now, when a job needs them), then runs the job. */
    private async runJob(
        job: ActiveJob,
        downloads: PluginManifest['games'][number]['downloads'],
        spec: AssetJob,
        title: string,
    ): Promise<void> {
        const { status } = job;
        const fetched = await downloadInputs(this.opts.downloads, downloads, () => job.cancelled);
        const shownBefore = mapsShown(spec.outDir);
        if (job.cancelled) {
            status.state = 'cancelled';
            return;
        }
        const start = this.opts.startAssetJob ?? startAssetJob;
        job.running = start(
            this.opts.entryFile,
            { ...spec, namedInputs: [...(spec.namedInputs ?? []), ...fetched], ...startingAt(job) },
            { onEvent: e => this.onEvent(status, e), log: this.opts.log },
        );
        const result = await job.running.done;
        /* a run that built nothing may still rewrite the locations (a dropped asset's leave), or
         * record the code that built the maps (all up to date, after an older record) */
        if (result.built > 0 || mapsShown(spec.outDir) !== shownBefore)
            this.opts.onAssetsUpdated(spec.gameId);
        /* the plugin author's to fix, not the player's: the map is written and the pins draw */
        for (const u of result.undeclaredPinCategories) this.opts.log(`pin category: ${u.line}`);
        endStatus(status, result, title);
    }

    /** Whether the last end of `gameId`'s build with this asset code was kept only in memory. */
    outcomeUnkept(gameId: string, sha256: string): boolean {
        return this.unkeptOutcomes.has(unkeptKey(gameId, sha256));
    }

    private liveLocation(gameId: string): string | null {
        return this.opts.currentLocation?.(gameId) ?? null;
    }

    /** The player walked into `place` in `gameId`: the running build of that game builds the
     * parts for it next (MAP-330), through a message, never a restart (MAP-332). */
    placeEntered(gameId: string, place: string | null): void {
        if (this.job) tellPlace(this.job, gameId, place);
    }

    /** `gameId` quit: its gentle build stops resting and reads as an ordinary one (MAP-480, MAP-481). */
    gameStopped = (gameId: string): void => tellGameStopped(this.job, gameId);

    cancelJob(): void {
        if (this.job?.status.state !== 'running') return;
        this.job.cancelled = true;
        this.job.running?.cancel();
    }

    /** The cog's plugin and job routes, and those for plugins added by URL when the cog can add
     * them. */
    routes(isPaired: (req: http.IncomingMessage) => boolean = () => false): Route[] {
        const posts: Record<string, (body: unknown) => Promise<string | null> | string | null> = {
            '/api/plugins/feature': body => {
                const r = FeatureRequestSchema.parse(body);
                return this.setFeature(r.pluginId, r.feature, r.on);
            },
            ...blockPosts(this),
            ...consentPosts(this.opts.consent),
            /* the build waits for the system's answer on the player's own files (FILES-19) */
            '/api/jobs/start': async body => {
                const r = JobRequestSchema.parse(body);
                await this.opts.refreshFolders();
                return this.startJob(r.gameId, r.folder);
            },
            ...foundFolderPosts(this),
            '/api/jobs/cancel': () => {
                this.cancelJob();
                return null;
            },
        };
        return [
            listingRoute(this, isPaired),
            ...consentRoutes(this.opts.consent),
            ...perm.permissionRoutesOf(this),
            {
                /* a game's maps and its plugin, for the Map (MAP-17) */
                method: 'GET',
                path: '/api/maps-built/',
                prefix: true,
                who: 'paired',
                handle: (_req, res, rest) => this.serveMapsBuilt(res, rest),
            },
            {
                /* a plugin's third-party notices, for Settings → About (SETTINGS-20) */
                method: 'GET',
                path: '/api/plugin-notices/',
                prefix: true,
                who: 'paired',
                handle: (_req, res, rest) => this.serveNotices(res, rest),
            },
            ...(this.opts.install?.routes.routes() ?? []),
            ...Object.entries(posts).map(([pathname, post]): Route => ({
                method: 'POST',
                path: pathname,
                who: 'paired',
                handle: (req, res) => this.answerPost(req, res, post),
            })),
            {
                /* the player's yes to the files a plugin reads: the grants the page showed
                 * (FILES-08) */
                method: 'POST',
                path: '/api/plugins/files',
                who: 'paired',
                handle: (req, res) =>
                    this.answerPost(
                        req,
                        res,
                        body => {
                            const r = AcceptFilesSchema.parse(body);
                            return this.acceptFiles(r.pluginId, r.grants, r.gameId);
                        },
                        MAX_ACCEPT_BODY_CHARS,
                    ),
            },
        ];
    }

    /* the id is matched against loaded games, never joined into a path */
    private serveMapsBuilt(res: http.ServerResponse, rawId: string): void {
        const games = this.manifests().flatMap(p => p.manifest.games);
        const id = games.find(g => encodeURIComponent(g.id) === rawId)?.id;
        /* a loaded game's plugin and maps, for the Map (MAP-17) */
        const owner = id === undefined ? undefined : this.ownerOf(id);
        if (id === undefined || !owner)
            return replyNoStore(res, 404, { error: 'no loaded plugin provides that game' });
        const plugin = { pluginId: owner.id, name: owner.name, version: owner.version };
        replyNoStore(res, 200, { plugin, maps: this.mapsBuilt(id) });
    }

    /* only a loaded plugin's own file: the id is matched, never joined into a path */
    private serveNotices(res: http.ServerResponse, rawId: string): void {
        const entry = this.loaded.plugins.find(p => encodeURIComponent(p.manifest.id) === rawId);
        sendNotices(res, entry?.dir ?? null);
    }

    /** The whole answer of GET /api/plugins with the disk looked at now, on this thread; the route
     * answers through `answerListing`. */
    listing(paired = false): PluginsResponse {
        return pluginsListing(this, { look: this.lookNow(this.opts.gameFolders()), paired });
    }

    private answerPost(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        post: (body: unknown) => Promise<string | null> | string | null,
        maxChars = MAX_BODY_CHARS,
    ): void {
        if (!fromOwnPage(req)) {
            replyNoStore(res, 403, { error: CROSS_ORIGIN });
            return;
        }
        void readRequestBody(req, maxChars).then(async body => {
            if (body.kind === 'too-large') return replyNoStore(res, 413, { error: 'too large' });
            let parsed = false;
            try {
                const json: unknown = body.text ? JSON.parse(body.text) : {};
                parsed = true;
                const problem = await post(json);
                replyNoStore(
                    res,
                    problem ? 409 : 200,
                    problem ? { error: problem } : { job: this.currentJob() },
                );
            } catch (e) {
                /* Reported: a body that isn't JSON, or a request the action's schema refuses, is
                 * answered 400; an action that threw after that (a bug, a disk failure) is logged
                 * and answered 500, not blamed on the request */
                const said = e instanceof Error ? e.message : String(e);
                const fault = parsed && !(e instanceof z.ZodError);
                if (fault) this.opts.log(`[plugins] ${said}`);
                replyNoStore(res, fault ? 500 : 400, { error: said });
            }
        }, abortedBody(res));
    }

    private onEvent(status: JobStatus, e: JobEvent): void {
        applyJobEvent(status, e);
        /* a part's maps or pictures are in the index now: screens draw them (MAP-52, MAP-140) */
        if (announcesAssets(e)) this.opts.onAssetsUpdated(status.gameId);
    }

    ownerOf(gameId: string): PluginManifest | undefined {
        return this.loaded.plugins.find(p => p.manifest.games.some(g => g.id === gameId))?.manifest;
    }
}
