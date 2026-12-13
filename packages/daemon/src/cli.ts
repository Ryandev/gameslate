import fs from 'node:fs';
import dns from 'node:dns/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, workerData } from 'node:worker_threads';
import { parseExtractArgs, runExtractJob } from './assets/extract-cli.js';
import { isAssetBuilderWorker, runAssetBuilderWorker } from './assets/builder-worker.js';
import { isAssetJobWorker, runAssetJobWorker } from './assets/job-worker.js';
import type { AssetJob } from './assets/job.js';
import { downloadInputsOrReport, publicDownloadCache } from './assets/downloads.js';
import { DirectAttach, DIRECT_POLL_MS } from './direct-attach.js';
import { InstallRoutes } from './install/install-routes.js';
import { readInstallState } from './install/install-state.js';
import { hiddenPresets } from './install/install-files.js';
import { PluginInstaller, PLUGINS_SUBDIR } from './install/installer.js';
import { publicOnlyFetch } from './install/public-host.js';
import { runDrive } from '@gameslate/drive';
import { runLaunchWrapper } from './launch-wrapper.js';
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
import { commandOf, linkLines, startupNotices } from './cli-commands.js';
import { extraAllowedHosts } from './host-allowlist.js';

declare const __GAMESLATE_VERSION__: string | undefined;
/* injected by the bundle; an unbundled run (tests, tsc output) has no release version */
const CORE_VERSION = typeof __GAMESLATE_VERSION__ === 'string' ? __GAMESLATE_VERSION__ : 'dev';

/* plugins added by URL: their manifests are re-read this often, and a download gives up after */
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const FIRST_UPDATE_CHECK_MS = 60 * 1000;
const WAITING_UPDATES_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 60 * 1000;

function defaultPaths() {
    const uid = process.getuid ? process.getuid() : 1000;
    const runtimeDir = process.env.XDG_RUNTIME_DIR ?? `/run/user/${uid}`;
    const configDir = path.join(os.homedir(), '.config', 'gameslate');
    const here = path.dirname(fileURLToPath(import.meta.url));
    // Outside the systemd unit (e.g. `gameslate extract-assets` run by hand) the env vars are unset:
    // prefer a source checkout (packages/daemon/dist, or the dist/gameslate.mjs bundle), else the
    // installed ~/.local/share/gameslate layout.
    const installRoot = path.join(os.homedir(), '.local', 'share', 'gameslate');
    const firstExisting = (...cands: string[]) => cands.find(c => fs.existsSync(c)) ?? cands[0];
    const webDistDir =
        process.env.GAMESLATE_WEB_DIR ??
        firstExisting(
            path.resolve(here, '../../web/dist'),
            path.resolve(here, '../packages/web/dist'),
            path.join(installRoot, 'web'),
        );
    /* plugins the player added by URL (install/installer.ts) */
    const installedRoot =
        process.env.GAMESLATE_INSTALLED_DIR ?? path.join(installRoot, 'installed');
    /* presets built with the core, then the player's own installs (later folders win) */
    const pluginDirs = [
        path.resolve(here, 'plugins'),
        path.resolve(here, '../../../dist/plugins'),
        path.join(installRoot, 'plugins'),
        path.join(installedRoot, PLUGINS_SUBDIR),
        ...(process.env.GAMESLATE_PLUGINS_DIR ? [process.env.GAMESLATE_PLUGINS_DIR] : []),
    ].filter((d, i, all) => all.indexOf(d) === i);
    const localAssetsDir =
        process.env.GAMESLATE_LOCAL_ASSETS_DIR ??
        path.join(os.homedir(), '.local', 'share', 'gameslate', 'local-assets');
    /* files plugins declare as downloads, fetched for asset jobs, named by their sha256 */
    const downloadsDir = path.join(installRoot, 'downloads');
    /* the sha1s of game images emulators ran, so a relaunch doesn't hash them again */
    const imageHashesFile = path.join(installRoot, 'image-hashes.json');
    return {
        imageHashesFile,
        port: Number(process.env.GAMESLATE_PORT ?? 4310),
        configDir,
        ipcSocketPath: process.env.GAMESLATE_SOCK ?? path.join(runtimeDir, 'gameslate.sock'),
        webDistDir,
        localAssetsDir,
        downloadsDir,
        pluginDirs,
        installedRoot,
    };
}

type Paths = ReturnType<typeof defaultPaths>;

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
    const given = args.length ? parseExtractArgs(args, subfolders) : null;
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
    paths: ReturnType<typeof defaultPaths>,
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
    paths: ReturnType<typeof defaultPaths>,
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
): Promise<{ installer: PluginInstaller; routes: InstallRoutes }> {
    const quickJs = await loadQuickJs();
    const log = (line: string) => console.error(line);
    const installer: PluginInstaller = new PluginInstaller({
        root: paths.installedRoot,
        fetch: publicFetch(),
        now: () => Date.now(),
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
    return { installer, routes: new InstallRoutes(installer, () => Date.now()) };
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
async function runWrapped(args: string[], paths: Paths, plugins: LoadedPlugins): Promise<number> {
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
    });
}

async function main() {
    const paths = defaultPaths();
    const args = process.argv.slice(2);
    const sub = commandOf(args);
    if (typeof sub !== 'string') {
        console.error(sub.message);
        process.exit(sub.exit);
    }
    if (sub === 'drive') process.exit(await runDrive(args.slice(1)));
    const plugins = await loadPlugins(paths.pluginDirs, {
        coreVersion: CORE_VERSION,
        log: line => console.error(line),
        isHidden: hiddenPresets(paths.installedRoot, savedHidden(paths)),
        gameFolders: gameFolderRoots(os.homedir(), line => console.error(line)),
    });

    if (sub === 'run') process.exit(await runWrapped(args, paths, plugins));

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
    console.log(`GameSlate daemon listening on port ${paths.port}`);
    for (const line of [...linkLines(urls), ...startupNotices(process.env)]) console.log(line);
    console.log(
        `  Plugins: ${plugins.plugins.map(p => `${p.manifest.id} ${p.manifest.version}`).join(', ') || 'none'}`,
    );

    const direct: DirectAttach = newDirectAttach(daemon, () => control, imageHashes(paths));
    const install = await pluginInstaller(paths, daemon, () => control);
    const control = pluginControl(paths, plugins, {
        onLiveSources: sources => direct.setPlugins(sources),
        onAssetsUpdated: gameId => daemon.announceAssetsUpdated(gameId),
        install,
    });
    direct.setPlugins(control.liveSources());
    const updateTimers = scheduleUpdates(install.installer);
    daemon.setPluginControl(control);
    /* GAMESLATE_DIRECT_ATTACH=0: only launch wrappers stream, and the daemon neither fills their
     * stats nor reports games running outside one (demo runs mustn't touch the machine's games) */
    const directAttach = process.env.GAMESLATE_DIRECT_ATTACH !== '0';
    if (directAttach) {
        daemon.setBridgeStateEnricher((gameId, state) => direct.enrich(gameId, state));
    }
    const directPollTimer = directAttach
        ? setInterval(() => direct.pollTick(), DIRECT_POLL_MS)
        : undefined;

    const shutdown = async () => {
        clearInterval(directPollTimer);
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
        console.error('Fatal GameSlate error:', err);
        process.exit(1);
    });
}
