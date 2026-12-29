import dns from 'node:dns/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractInputs, readsText, runExtractJob } from '../assets/extract-cli.js';
import { downloadInputsOrReport, publicDownloadCache } from '../assets/downloads.js';
import type { ConsentDesk } from '../attach/consent-desk.js';
import { DirectAttach, DIRECT_POLL_MS } from '../attach/direct-attach.js';
import { daemonLoop } from '../loop-watch.js';
import { InstallRoutes } from '../install/install-routes.js';
import { hiddenAtStart, pcProblemHere } from '../install/install-start.js';
import { readInstallState } from '../install/install-state.js';
import { hiddenPresets } from '../install/install-files.js';
import { PluginInstaller } from '../install/installer.js';
import { publicOnlyFetch } from '../install/public-host.js';
import { runDriveCommand } from './drive-command.js';
import { pluginLogFor } from './plugin-log.js';
import { startOrStop, stopForSocketPath, warnIfIpChanged } from './start-notes.js';
import { runLaunchWrapper, type WrapperProblems } from '../attach/launch-wrapper.js';
import { attachProblems, problemsFor } from '../problems/daemon-problems.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { localLocationNames } from '../pack/location-names.js';
import { localMissionLabels } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { gameFolderRoots, refreshKnownFolders } from '../game-folders/game-folders.js';
import { RunningFolders } from '../game-folders/running-folders.js';
import { BuildQuestion } from '../plugins/build-question.js';
import { assetJobFor, PluginControl } from '../plugins/control.js';
import { coalescedAssetsUpdated } from '../plugins/assets-announcer.js';
import { FileGrants } from '../plugins/file-grants.js';
import { fileGrantsForgettingFolders } from '../plugins/found-folders.js';
import { clearLeftovers, folderCheck, readerSources, watchBlocks } from '../attach/block-watch.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { wrapperGate } from '../attach/source-gate.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { QUIET_HOOKS } from './quiet-hooks.js';
import {
    disposeReplaced,
    inspectForInstall,
    loadPlugins,
    packProvidersOf,
    type LoadedPlugins,
    type LoadOptions,
} from '../plugins/loader.js';
import { loadQuickJs } from '@gameslate/sdk/host';
import { loadOrCreateDaemonConfig } from '../config/daemon-config.js';
import { GameSlateDaemon } from '../server.js';
import { runLoopbackCommand } from '../loopback-commands.js';
import { fixedOnByEnv } from '../network/network-access.js';
import { commandOf, directAttachOn } from './commands.js';
import { ownReaderDeps, startOwnReaders } from '../attach/own-readers.js';
import { pickOs } from './pick-os.js';
import { extraAllowedHosts } from '../network/host-allowlist.js';
import type { DaemonPaths as Paths } from '../config/daemon-paths.js';
import { devLoad, networkOf, startPaths, type DevWindows } from './dev-windows.js';
import { announceStart } from './announce.js';
import { currentOs, processesOf, wallClockMs, type Os } from '@gameslate/sources';
import { startTesterUpdates } from '../updates/tester-updater.js';
import type { Tray } from '../tray/tray.js';
import { startWindowsTray } from '../tray/windows-tray.js';
import { schedulePluginUpdates } from '../install/update-timers.js';

declare const __GAMESLATE_VERSION__: string | undefined;
/* injected by the bundle; an unbundled run (tests, tsc output) has no release version */
const CORE_VERSION = typeof __GAMESLATE_VERSION__ === 'string' ? __GAMESLATE_VERSION__ : 'dev';
/* the tester's build: started by GameSlate.cmd, which names the folder it was unpacked to */
const TESTER = { appDir: process.env.GAMESLATE_APP_DIR, installed: CORE_VERSION };
/* where `open`, `status`, `pairing`, `certificate` and `install-open` print (loopback-commands.ts) */
const terminalFor = (paths: Paths) => ({
    appDir: TESTER.appDir,
    configDir: paths.configDir,
    say: (line: string) => console.log(line),
});

/* a plugin's download gives up after */
const FETCH_TIMEOUT_MS = 60 * 1000;

/** The presets the player hid, from the install record. A damaged record hides none here; the
 * daemon's cog reports it (PluginInstaller.damaged). */
function savedHidden(paths: Paths): ReadonlySet<string> {
    try {
        return new Set(readInstallState(paths.installedRoot).hidden);
    } catch (e) {
        /* Recovered: unreadable install state hides no presets here; the installer reports it as
         * damaged and refuses changes, so the daemon still starts */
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
    ).useLocationNames(localLocationNames(paths.localAssetsDir, line => console.error(line)));
}

function resolveGame(plugins: LoadedPlugins, name: string) {
    for (const { manifest } of plugins.plugins) {
        const game = manifest.games.find(g => g.id === name || g.aliases?.includes(name));
        if (game) return game;
    }
    return null;
}

/** The daemon's look at running games; `control` is read only once the daemon runs. */
function newDirectAttach(
    daemon: GameSlateDaemon,
    control: () => PluginControl,
    hashes: ImageHashes,
): DirectAttach {
    return new DirectAttach(daemon, [], {
        titleOf: gameId => gameTitle(control().manifests(), gameId),
        blocksProblem: () => control().gate().problem(),
        log: line => console.log(line),
        hashes,
        steamLibraries: () => gameFolderRoots(os.homedir(), () => {}).steamLibraries,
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

/* Every fetch the daemon makes for plugins: https, public hosts only, redirects checked. */
const lookupAll = async (host: string) =>
    (await dns.lookup(host, { all: true })).map(a => a.address);
const publicFetchFor = (timeoutMs: number) => publicOnlyFetch(lookupAll, fetch, timeoutMs);
const publicFetch = () => publicFetchFor(FETCH_TIMEOUT_MS);
/* asking a guide's site whether it can be framed (GUIDES-07): a slow site is `unknown` */
const GUIDE_CHECK_TIMEOUT_MS = 10_000;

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
    /* the same question every reader and builder asks: is this game Blocked? (SETTINGS-296) */
    const control = pluginControl(paths, plugins, undefined, QUIET_HOOKS);
    if (control.gameBlocked(game.id)) {
        console.error(`Reading ${game.title} is blocked in Settings, so no maps are built.`);
        return 1;
    }
    /* the folders its plugin offers are built from only when no files are named, so the game's
     * hold on them stands for those, as in the cog (SETTINGS-670) */
    const pluginId = plugins.plugins.find(p => p.manifest.games.some(g => g.id === game.id))
        ?.manifest.id;
    const held = pluginId !== undefined && control.mapsHeld({ pluginId, gameId: game.id });
    for (const line of readsText(game.inputs)) console.log(line);
    const pc = gameFolderRoots(os.homedir(), line => console.error(line));
    const folderOk = folderCheck(paths.configDir, pc);
    const inputs = extractInputs(game, args.slice(2), pc, folder =>
        held ? "this game's folders are off in Permissions" : folderOk(folder),
    );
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

/** The cog's plugin switches and jobs, over the player's saved settings. Every caller names the
 * desk its first-time prompts are answered at: left out, nobody could answer one. */
function pluginControl(
    paths: Paths,
    plugins: LoadedPlugins,
    consent: ConsentDesk | undefined,
    hooks: Pick<
        ConstructorParameters<typeof PluginControl>[0],
        'onLiveSources' | 'onAssetsUpdated' | 'currentLocation' | 'install' | 'reading'
    >,
): PluginControl {
    const running = new RunningFolders(
        paths.configDir,
        line => console.error(line),
        pid => {
            const processes = processesOf(currentOs());
            return {
                exePath: () => processes.exePath(pid),
                environment: () => processes.environment(pid),
            };
        },
    );
    return new PluginControl({
        loaded: plugins,
        buildQuestion: new BuildQuestion(paths.configDir, line => console.error(line)),
        blocks: new ReadingBlocks(paths.configDir, line => console.error(line)),
        fileGrants: new FileGrants(paths.configDir, line => console.error(line)),
        coreVersion: CORE_VERSION,
        entryFile: fileURLToPath(import.meta.url),
        consent,
        /* with no desk the control reads the answers file itself (SETTINGS-290, 296) */
        consents:
            consent === undefined
                ? new ReadingConsents(paths.configDir, line => console.error(line))
                : undefined,
        localAssetsDir: paths.localAssetsDir,
        downloads: downloadCache(paths),
        log: line => console.error(line),
        gameFolders: () =>
            gameFolderRoots(os.homedir(), line => console.error(line), undefined, running),
        runningFolders: running,
        refreshFolders: () => refreshKnownFolders(),
        ...hooks,
    });
}

/** Plugins added by URL: the installer, reloading the plugin folders into the daemon after a
 * change (a plugin whose folder didn't change keeps its loaded code), and its routes. */
async function pluginInstaller(
    paths: Paths,
    daemon: GameSlateDaemon,
    control: () => PluginControl,
    loading: Pick<LoadOptions, 'onProblem' | 'known' | 'only'>,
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
        pcProblem: pcProblemHere(line => console.error(line)),
        loaded: () => control().manifests(),
        isRunning: games => {
            const active = daemon.activeGame();
            return active !== null && games.includes(active);
        },
        /* the tester's build updates only through the core's signed channel (UPDATES-17) */
        selfUpdates: TESTER.appDir === undefined,
        fileGrants: fileGrantsForgettingFolders(paths.configDir, log, control, daemon.consent),
        reload: async () => {
            const previous = control().loadedPlugins();
            const loaded = await loadPlugins(paths.pluginDirs, {
                coreVersion: CORE_VERSION,
                log,
                isHidden: hiddenPresets(paths.installedRoot, installer.hiddenIds()),
                previous,
                gameFolders: gameFolderRoots(os.homedir(), line => console.error(line)),
                ...loading,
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
    return { installer, routes: new InstallRoutes(installer, undefined, paths.wantedFile) };
}

function daemonOptionsOf(
    paths: Paths,
    config: ReturnType<typeof loadOrCreateDaemonConfig>['config'],
    dev?: DevWindows,
) {
    return {
        ...paths,
        extraHosts: extraAllowedHosts(process.env.GAMESLATE_ALLOWED_HOSTS),
        network: networkOf(config.lanAccess ?? false, fixedOnByEnv(process.env), dev),
        guideFetch: publicFetchFor(GUIDE_CHECK_TIMEOUT_MS),
    };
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
    /* no desk: the daemon asks, the wrapper answers nothing */
    const control = pluginControl(paths, plugins, undefined, QUIET_HOOKS);
    const providers = packProvidersOf(plugins.plugins);
    return runLaunchWrapper(cmdArgs, paths.ipcEndpoint, {
        /* every source whose plugin reads live: the gate judges each against the blocks as the
         * wrapper goes (SETTINGS-74) */
        plugins: control.gate().switchedOn(),
        gate: wrapperGate(control),
        providers,
        hashes: imageHashes(paths),
        problems,
    });
}

/* GAMESLATE_DIRECT_ATTACH=0: only launch wrappers stream, and the daemon neither fills their
 * stats nor reports games running outside one (demo runs mustn't touch the machine's games) */
function startDirectAttach(
    daemon: GameSlateDaemon,
    direct: DirectAttach,
): ReturnType<typeof setInterval> | undefined {
    if (!directAttachOn(process.env, currentOs().desktop)) return undefined;
    daemon.setBridgeStateEnricher((gameId, state) =>
        daemonLoop.run('direct attach', () => direct.enrich(gameId, state)),
    );
    return setInterval(
        () => daemonLoop.run('process scan', () => direct.pollTick()),
        DIRECT_POLL_MS,
    );
}

/* the daemon's own timers: the watch on its event loop (REPORTS-28), direct attach, and the block
 * file's watch (SETTINGS-73), and what an interrupted delete of maps left (SETTINGS-721) */
function startDaemonTimers(
    daemon: GameSlateDaemon,
    readers: { direct: DirectAttach; own: ReturnType<typeof startOwnReaders> },
    control: PluginControl,
): () => void {
    const { direct, own } = readers;
    clearLeftovers(control.opts.localAssetsDir, line => console.error(line));
    const stopBlockWatch = watchBlocks(control, readerSources(direct, own));
    const stopLoopWatch = daemonLoop.start();
    const directPollTimer = startDirectAttach(daemon, direct);
    return () => {
        stopLoopWatch();
        stopBlockWatch();
        clearInterval(directPollTimer);
    };
}

/* this PC's game folders as GameSlate starts: on Windows, once Windows has said where the
 * player's own files are, before any folder is judged (FILES-19). The launch wrapper builds
 * nothing and starts with every game, so it doesn't wait for Windows. */
async function startingFolders(sub: string) {
    if (sub !== 'run') await refreshKnownFolders();
    return gameFolderRoots(os.homedir(), line => console.error(line));
}

export async function main(given: Os | undefined, dev?: DevWindows) {
    pickOs(given);
    const paths = startPaths(dev);
    const args = process.argv.slice(2);
    const sub = commandOf(args);
    if (typeof sub !== 'string') {
        console.error(sub.message);
        process.exit(sub.exit);
    }
    if (sub === 'drive') process.exit(await runDriveCommand(import.meta.url, args.slice(1)));
    const asked = await runLoopbackCommand(sub, args.slice(1), paths.port, terminalFor(paths));
    if (asked !== null) process.exit(asked);
    /* where a plugin's failures go: the daemon's problem log, or a wrapper's link to it; the
     * other commands keep none (docs/specs/reports.md) */
    const problems = problemsFor(sub, paths, CORE_VERSION);
    const plugins = await loadPlugins(paths.pluginDirs, {
        coreVersion: CORE_VERSION,
        log: pluginLogFor(sub, line => console.error(line)),
        onProblem: problems.add,
        isHidden: await hiddenAtStart(sub, paths, savedHidden(paths)),
        gameFolders: await startingFolders(sub),
        ...devLoad(dev),
    });

    stopForSocketPath(paths);
    if (sub === 'run') process.exit(await runWrapped(args, paths, plugins, problems.wrapper));

    if (sub === 'extract-assets') process.exit(await runExtractAssets(args, paths, plugins));

    const { config, ipChangedFrom, firstRun } = loadOrCreateDaemonConfig(paths.configDir);
    const daemonOptions = daemonOptionsOf(paths, config, dev);

    const daemon = new GameSlateDaemon(daemonOptions);
    const problemLog = attachProblems(daemon, problems, paths.webDistDir, CORE_VERSION);
    warnIfIpChanged(ipChangedFrom, config.lastKnownIp);

    daemon.setPacks(packCatalogOf(plugins, paths));
    daemon.setRegistry(plugins.registry, plugins.registryManifests);
    await startOrStop(() => daemon.start());
    announceStart({ port: paths.port, daemon, plugins, firstRun }, line => console.log(line));

    const hashes = imageHashes(paths);
    const direct: DirectAttach = newDirectAttach(daemon, () => control, hashes);
    const deps = ownReaderDeps({
        hashes,
        problems: problemLog,
        log: console.log,
        control: () => control,
        programs: dev?.programs,
    });
    const own = startOwnReaders(daemon, deps, currentOs());
    const install = await pluginInstaller(paths, daemon, () => control, {
        onProblem: problems.add,
        ...devLoad(dev),
    });
    const control = pluginControl(paths, plugins, daemon.consent, {
        onLiveSources: readerSources(direct, own),
        onAssetsUpdated: coalescedAssetsUpdated(gameId => daemon.announceAssetsUpdated(gameId)),
        currentLocation: gameId => daemon.locationOf(gameId),
        reading: () => ({ records: daemon.readingNow.list(), activeGame: daemon.activeGame() }),
        install,
    });
    const updateTimers = schedulePluginUpdates(install.installer, TESTER.appDir !== undefined);
    daemon.setPluginControl(control);
    install.routes.startFirstStart();
    const stopTimers = startDaemonTimers(daemon, { direct, own }, control);

    let tray: Tray | null = null;
    const shutdown = async (code = 0) => {
        /* no uninstall starts once stopping; one started holds off a restart (UNINSTALL-05, 06) */
        const exitCode = daemon.uninstall.stoppingWith(code);
        await tray?.stop();
        stopTimers();
        install.routes.stop();
        for (const r of own) r.stop();
        for (const t of updateTimers) clearTimeout(t);
        direct.close();
        await daemon.stop();
        process.exit(exitCode);
    };
    updateTimers.push(...startTesterUpdates(TESTER, daemon, publicFetchFor, shutdown));
    tray = startWindowsTray(TESTER.appDir, paths.port, {
        daemon,
        titleOf: gameId => gameTitle(control.manifests(), gameId),
        shutdown,
        log: line => console.log(line),
    });
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void shutdown());
}
