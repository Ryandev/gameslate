import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, workerData } from 'node:worker_threads';
import { declaredExtensions, parseExtractArgs, runExtractJob } from './assets/extract-cli.js';
import { isAssetBuilderWorker, runAssetBuilderWorker } from './assets/builder-worker.js';
import { isAssetJobWorker, runAssetJobWorker } from './assets/job-worker.js';
import type { AssetJob } from './assets/job.js';
import { downloadInputsOrReport, publicDownloadCache } from './assets/downloads.js';
import { DirectAttach, DIRECT_POLL_MS } from './direct-attach.js';
import { InstallRoutes } from './install/install-routes.js';
import { readInstallState } from './install/install-state.js';
import { hiddenPresets } from './install/install-files.js';
import { PluginInstaller } from './install/installer.js';
import { publicOnlyFetch } from './install/public-host.js';
import { runDrive } from '@gameslate/drive';
import { runLaunchWrapper, type WrapperProblems } from './launch-wrapper.js';
import { recordCrash } from './crash-record.js';
import { attachProblems, DAEMON_BUNDLE, daemonProblems, problemsFor } from './daemon-problems.js';
import type { ProblemLog } from './problem-log.js';
import { ImageHashes } from './image-hashes.js';
import { localMissionLabels } from './mission-labels.js';
import { PackCatalog } from './pack-views.js';
import { gameFolderRoots } from './game-folders.js';
import { offeredInputs } from './input-folders.js';
import { assetJobFor, PluginControl } from './plugin-control.js';
import { PluginSettings } from './plugin-settings.js';
import {
    disposeReplaced,
    inspectForInstall,
    loadPlugins,
    packProvidersOf,
    type LoadedPlugins,
} from './plugin-loader.js';
import { loadQuickJs } from '@gameslate/sdk/host';
import { GameSlateDaemon, loadOrCreateDaemonConfig } from './server.js';
import {
    commandOf,
    directAttachOn,
    linkLines,
    pageToOpen,
    startupNotices,
} from './cli-commands.js';
import { NetcmdAttach, netcmdSettings, runNetcmdAttach } from './netcmd-attach.js';
import { extraAllowedHosts } from './host-allowlist.js';
import { daemonPaths, type DaemonPaths } from './daemon-paths.js';
import { wallClockMs } from '@gameslate/sources';

declare const __GAMESLATE_VERSION__: string | undefined;
/* injected by the bundle; an unbundled run (tests, tsc output) has no release version */
const CORE_VERSION = typeof __GAMESLATE_VERSION__ === 'string' ? __GAMESLATE_VERSION__ : 'dev';

/* plugins added by URL: their manifests are re-read this often, and a download gives up after */
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const FIRST_UPDATE_CHECK_MS = 60 * 1000;
const WAITING_UPDATES_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 60 * 1000;

type Paths = DaemonPaths;

/** The presets the player hid, from the install record. A damaged record hides none here; the
 * daemon's cog reports it (PluginInstaller.damaged). */
function savedHidden(paths: Paths): ReadonlySet<string> {
    try {
        return new Set(readInstallState(paths.installedRoot).hidden);
    } catch (e) {
        console.error(`[plugins] ${e instanceof Error ? e.message : String(e)}`);
        return new Set();
    }
}

/* a game by its id, or by an alias its plugin's manifest gives it (`oot`) */
/** The loaded packs, served with the mission labels extracted on this PC. */
function packCatalogOf(plugins: LoadedPlugins, paths: Paths): PackCatalog {
    return new PackCatalog(
        plugins.packs,
        plugins.assets.keys(),
        localMissionLabels(paths.localAssetsDir),
        packProvidersOf(plugins.plugins),
    );
}

function resolveGame(plugins: LoadedPlugins, name: string) {
    for (const { manifest } of plugins.plugins) {
        const game = manifest.games.find(g => g.id === name || g.aliases?.includes(name));
        if (game) return game;
    }
    return null;
}

type ExtractGame = NonNullable<ReturnType<typeof resolveGame>>;

/** The daemon's look at running games; `control` is read only once the daemon runs. */
function newDirectAttach(
    daemon: GameSlateDaemon,
    control: () => PluginControl,
    hashes: ImageHashes,
): DirectAttach {
    return new DirectAttach(daemon, [], {
        titleOf: gameId => gameTitle(control().manifests(), gameId),
        log: line => console.log(line),
        hashes,
    });
}

/** The daemon's reader through RetroArch's network commands or DuckStation's GDB server, when
 * the player names a disc (docs/specs/netcmd.md, duckstation.md); null otherwise. */
function newNetcmdAttach(
    daemon: GameSlateDaemon,
    hashes: ImageHashes,
    problems: ProblemLog,
): { setPlugins: NetcmdAttach['setPlugins']; stop: () => void } | null {
    const settings = netcmdSettings(process.env);
    if (!settings) return null;
    const attach = new NetcmdAttach(daemon, [], {
        settings,
        hashes,
        log: line => console.log(line),
        onProblem: record => problems.add(record),
    });
    daemon.onWrapperMessage(() => attach.wrapperConnected());
    const stop = runNetcmdAttach(attach);
    console.log(
        `  Reading ${path.basename(settings.disc)} through ${settings.emulator.via} (${settings.emulator.protocol.toUpperCase()} ${settings.port})`,
    );
    return { setPlugins: sources => attach.setPlugins(sources), stop };
}

const imageHashes = (paths: Paths) =>
    new ImageHashes({ file: paths.imageHashesFile, log: line => console.error(line) });

/* Sources only cover games their manifest lists (the loader refuses others), so a miss is a bug. */
function gameTitle(plugins: LoadedPlugins['plugins'], gameId: string): string {
    for (const { manifest } of plugins) {
        const game = manifest.games.find(g => g.id === gameId);
        if (game) return game.title;
    }
    throw new Error(`no loaded plugin lists the game ${gameId}`);
}

/* The job's inputs: the files or folder given, else the folder the plugin offers; or why not. */
function extractInputs(
    game: ExtractGame,
    args: readonly string[],
):
    | (Pick<AssetJob, 'inputs' | 'inputRoot' | 'checkedDirs' | 'pick'> & { outDir?: string })
    | string {
    const subfolders = game.inputs.flatMap(i => i.subfolders ?? []);
    const given = args.length
        ? parseExtractArgs(args, subfolders, declaredExtensions(game.inputs))
        : null;
    if (typeof given === 'string') return given;
    if (given?.inputs.length) return given;
    const offered = offeredInputs(
        game,
        gameFolderRoots(os.homedir(), line => console.error(line)),
    );
    if (!offered)
        return `None of the folders the plugin offers for ${game.id} exist; give --input-dir.`;
    if (typeof offered === 'string') return `The plugin for ${game.id} ${offered}.`;
    return {
        inputs: offered.inputs,
        inputRoot: offered.dir,
        checkedDirs: offered.checkedDirs,
        pick: 'folder',
        outDir: given?.outDir,
    };
}

/* Every fetch the daemon makes for plugins: https, public hosts only, redirects checked. */
const lookupAll = async (host: string) =>
    (await dns.lookup(host, { all: true })).map(a => a.address);
const publicFetch = () => publicOnlyFetch(lookupAll, fetch, FETCH_TIMEOUT_MS);

const downloadCache = (paths: Paths) =>
    publicDownloadCache(paths.downloadsDir, lookupAll, line => console.error(line));

/**
 * `gameslate extract-assets <id|alias> [--input <file> ... | --input-dir <folder>] [--out-dir]`:
 * a sandboxed extraction job, with the game's declared downloads fetched first. Without files,
 * the folder its plugin offers (as the cog does). Returns the exit code.
 */
async function runExtractAssets(
    args: readonly string[],
    paths: Paths,
    plugins: LoadedPlugins,
): Promise<number> {
    const game = resolveGame(plugins, args[1] ?? '');
    const assets = game ? plugins.assets.get(game.id) : undefined;
    if (!game || !assets) {
        console.error(`No plugin builds assets for "${args[1] ?? ''}".`);
        return 1;
    }
    const inputs = extractInputs(game, args.slice(2));
    if (typeof inputs === 'string') {
        console.error(inputs);
        return 1;
    }
    const { outDir = path.join(paths.localAssetsDir, game.id), ...from } = inputs;
    const downloaded = await downloadInputsOrReport(downloadCache(paths), game.downloads, line =>
        console.error(line),
    );
    if (!downloaded) return 1;
    return runExtractJob(
        fileURLToPath(import.meta.url),
        assetJobFor({
            coreVersion: CORE_VERSION,
            gameId: game.id,
            assets,
            registry: plugins.registry,
            from,
            downloaded,
            outDir,
        }),
    );
}

/** The cog's plugin switches and jobs, over the player's saved settings. */
function pluginControl(
    paths: Paths,
    plugins: LoadedPlugins,
    hooks: Pick<
        ConstructorParameters<typeof PluginControl>[0],
        'onLiveSources' | 'onAssetsUpdated' | 'install'
    >,
): PluginControl {
    return new PluginControl({
        loaded: plugins,
        settings: new PluginSettings(paths.configDir),
        coreVersion: CORE_VERSION,
        entryFile: fileURLToPath(import.meta.url),
        localAssetsDir: paths.localAssetsDir,
        downloads: downloadCache(paths),
        log: line => console.error(line),
        gameFolders: () => gameFolderRoots(os.homedir(), line => console.error(line)),
        ...hooks,
    });
}

/** Plugins added by URL: the installer, reloading the plugin folders into the daemon after a
 * change (a plugin whose folder didn't change keeps its loaded code), and its routes. */
async function pluginInstaller(
    paths: Paths,
    daemon: GameSlateDaemon,
    control: () => PluginControl,
    problems: ProblemLog,
): Promise<{ installer: PluginInstaller; routes: InstallRoutes }> {
    const quickJs = await loadQuickJs();
    const log = (line: string) => console.error(line);
    const installer: PluginInstaller = new PluginInstaller({
        root: paths.installedRoot,
        fetch: publicFetch(),
        now: wallClockMs,
        inspect: (dir, manifest) =>
            inspectForInstall(quickJs, dir, manifest, {
                coreVersion: CORE_VERSION,
                log,
                gameFolders: gameFolderRoots(os.homedir(), line => console.error(line)),
            }),
        loaded: () => control().manifests(),
        isRunning: games => {
            const active = daemon.activeGame();
            return active !== null && games.includes(active);
        },
        reload: async () => {
            const previous = control().loadedPlugins();
            const loaded = await loadPlugins(paths.pluginDirs, {
                coreVersion: CORE_VERSION,
                log,
                onProblem: record => problems.add(record),
                isHidden: hiddenPresets(paths.installedRoot, installer.hiddenIds()),
                previous,
                gameFolders: gameFolderRoots(os.homedir(), line => console.error(line)),
            });
            daemon.setPacks(packCatalogOf(loaded, paths));
            daemon.setRegistry(loaded.registry, loaded.registryManifests);
            control().setLoaded(loaded);
            disposeReplaced(previous, loaded);
            log(
                `[plugins] reloaded: ${loaded.plugins.map(p => `${p.manifest.id} ${p.manifest.version}`).join(', ') || 'none'}`,
            );
        },
    });
    return { installer, routes: new InstallRoutes(installer) };
}

/** The update checks: soon after start, then hourly; pending automatic updates every minute. */
function scheduleUpdates(installer: PluginInstaller): NodeJS.Timeout[] {
    const report = (e: unknown) =>
        console.error(`[plugins] updates: ${e instanceof Error ? e.message : String(e)}`);
    const check = () => void installer.checkForUpdates().catch(report);
    return [
        setTimeout(check, FIRST_UPDATE_CHECK_MS),
        setInterval(check, UPDATE_CHECK_MS),
        setInterval(() => void installer.applyWaitingUpdates().catch(report), WAITING_UPDATES_MS),
    ].map(t => t.unref());
}

/** `gameslate run -- <game>`: the game's exit code. */
async function runWrapped(
    args: string[],
    paths: Paths,
    plugins: LoadedPlugins,
    problems: WrapperProblems,
): Promise<number> {
    const sep = args.indexOf('--');
    const cmdArgs = sep !== -1 ? args.slice(sep + 1) : args.slice(1);
    const control = pluginControl(paths, plugins, {
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
    });
    const sources = control.liveSources();
    const providers = packProvidersOf(plugins.plugins);
    return runLaunchWrapper(cmdArgs, paths.ipcSocketPath, {
        plugins: sources,
        providers,
        hashes: imageHashes(paths),
        problems,
    });
}

/* the start lines in the console, and the page opened when the launcher asks (WINDOWS-13) */
function announceStart(
    port: number,
    urls: Parameters<typeof pageToOpen>[1],
    plugins: LoadedPlugins,
): void {
    console.log(`GameSlate daemon listening on port ${port}`);
    for (const line of [...linkLines(urls), ...startupNotices(process.env)]) console.log(line);
    console.log(
        `  Plugins: ${plugins.plugins.map(p => `${p.manifest.id} ${p.manifest.version}`).join(', ') || 'none'}`,
    );
    const page = pageToOpen(process.env, urls, process.platform);
    /* explorer.exe answers 1 even when it opened the page: only a failure to start it is said */
    if (page)
        execFile(page.program, [page.url], () => {}).on('error', e =>
            console.error(`[open] ${e.message}`),
        );
}

async function main() {
    const paths = daemonPaths({
        env: process.env,
        home: os.homedir(),
        uid: process.getuid ? process.getuid() : 1000,
        here: path.dirname(fileURLToPath(import.meta.url)),
    });
    const args = process.argv.slice(2);
    const sub = commandOf(args);
    if (typeof sub !== 'string') {
        console.error(sub.message);
        process.exit(sub.exit);
    }
    if (sub === 'drive') process.exit(await runDrive(args.slice(1)));
    /* where a plugin's failures go: the daemon's problem log, or a wrapper's link to it; the
     * other commands keep none (docs/specs/reports.md) */
    const problems = problemsFor(sub, paths, CORE_VERSION);
    const plugins = await loadPlugins(paths.pluginDirs, {
        coreVersion: CORE_VERSION,
        log: line => console.error(line),
        onProblem: problems.add,
        isHidden: hiddenPresets(paths.installedRoot, savedHidden(paths)),
        gameFolders: gameFolderRoots(os.homedir(), line => console.error(line)),
    });

    if (sub === 'run') process.exit(await runWrapped(args, paths, plugins, problems.wrapper));

    if (sub === 'extract-assets') process.exit(await runExtractAssets(args, paths, plugins));

    const { config, ipChangedFrom } = loadOrCreateDaemonConfig(paths.configDir);
    const daemonOptions = {
        ...paths,
        extraHosts: extraAllowedHosts(process.env.GAMESLATE_ALLOWED_HOSTS),
    };

    if (sub === 'status') {
        const urls = new GameSlateDaemon(daemonOptions).getScreenUrls();
        console.log('GameSlate LAN URLs:');
        for (const line of linkLines(urls)) console.log(line);
        return;
    }

    const daemon = new GameSlateDaemon(daemonOptions);
    const problemLog = attachProblems(daemon, problems.log, paths.webDistDir, CORE_VERSION);
    if (ipChangedFrom) {
        console.warn(
            `[WARN] Host LAN IP changed from ${ipChangedFrom} to ${config.lastKnownIp}! ` +
                `Assign a router DHCP reservation or use the .local mDNS URL so browser storage stays on one origin.`,
        );
    }

    daemon.setPacks(packCatalogOf(plugins, paths));
    daemon.setRegistry(plugins.registry, plugins.registryManifests);
    await daemon.start();
    const urls = daemon.getScreenUrls();
    announceStart(paths.port, urls, plugins);

    const hashes = imageHashes(paths);
    const direct: DirectAttach = newDirectAttach(daemon, () => control, hashes);
    const netcmd = newNetcmdAttach(daemon, hashes, problemLog);
    const install = await pluginInstaller(paths, daemon, () => control, problemLog);
    const control = pluginControl(paths, plugins, {
        onLiveSources: sources => [direct, netcmd].forEach(r => r?.setPlugins(sources)),
        onAssetsUpdated: gameId => daemon.announceAssetsUpdated(gameId),
        install,
    });
    direct.setPlugins(control.liveSources());
    netcmd?.setPlugins(control.liveSources());
    const updateTimers = scheduleUpdates(install.installer);
    daemon.setPluginControl(control);
    /* GAMESLATE_DIRECT_ATTACH=0: only launch wrappers stream, and the daemon neither fills their
     * stats nor reports games running outside one (demo runs mustn't touch the machine's games) */
    const directAttach = directAttachOn(process.env, process.platform);
    if (directAttach) {
        daemon.setBridgeStateEnricher((gameId, state) => direct.enrich(gameId, state));
    }
    const directPollTimer = directAttach
        ? setInterval(() => direct.pollTick(), DIRECT_POLL_MS)
        : undefined;

    const shutdown = async () => {
        clearInterval(directPollTimer);
        netcmd?.stop();
        for (const t of updateTimers) clearTimeout(t);
        direct.close();
        await daemon.stop();
        process.exit(0);
    };
    process.on('SIGINT', () => void shutdown());
    process.on('SIGTERM', () => void shutdown());
}

/* the same file runs extraction jobs and their builder threads (assets/job-worker.ts, builder-worker.ts) */
const job: unknown = isMainThread ? undefined : workerData;
if (isAssetJobWorker(job)) {
    void runAssetJobWorker(job);
} else if (isAssetBuilderWorker(job)) {
    void runAssetBuilderWorker(job);
} else {
    main().catch(err => {
        if (daemonProblems.log)
            recordCrash(daemonProblems.log, err, 'uncaught-exception', DAEMON_BUNDLE);
        console.error('Fatal GameSlate error:', err);
        process.exit(1);
    });
}
