import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { guardNotNull } from '../guard.js';
import { PluginManifestSchema, SDK_API, type PluginManifest } from '../plugin-package/manifest.js';
import { contractProblemOfRaw, minSdkProblemOfRaw } from '../plugin-package/min-sdk.js';
import type { PluginModule } from '../plugin/index.js';
import { AssetSandbox, InputSet } from './asset-sandbox.js';
import { describedProblem, factsProblem, undeclaredBuilds } from './described-problem.js';
import { PluginSandbox, type PluginLimits } from './live-sandbox.js';
import { openGame } from './open-game.js';
import { pinnedFile, textOf } from './pinned-file.js';
import type { WasmFile } from './wasm-host.js';
import { loadWasm } from './load-wasm.js';
import { sourcesByGame } from './by-game-sources.js';
import { OpenGames } from './open-games.js';
import { liveFileFor } from '../plugin-package/live-file.js';
import type { GamePlugin } from '../plugin/index.js';
import { SourceFactsShape } from '../sandbox-protocol.js';
import { PinCategorySchema, type PinCategory } from '../catalogue/pin-categories.js';
import { inspectPluginRegistry } from './plugin-registry.js';
import type { GameManifest } from '../registry.js';
import type { ProblemRecord } from '../problems.js';
import type { SandboxCall } from './sandbox-problems.js';

export { loadWasm };

/*
 * Checks a built plugin folder exactly as the Mabel core does before running it: the manifest
 * against its schema, the contract version, each code file and WebAssembly module against its
 * hash (and each module against the import allow-list, wasm-host.ts), then the live code and the
 * asset code loaded in their sandboxes and checked against what the manifest declares, and the
 * registry data it carries against its schemas (plugin-registry.ts).
 * The core's loader and `mabel-plugin validate` both use this.
 */

export type ManifestResult = { manifest: PluginManifest } | { problem: string };

/* the released plugins' largest is 36 KB (2027-01-01) */
const MANIFEST_MAX_BYTES = 2 * 1024 * 1024;
/* a manifest wrong in many ways is told its first few */
const ISSUES_TOLD = 10;

export function readPluginManifest(dir: string, coreSdk?: string): ManifestResult {
    let raw: unknown;
    try {
        const file = path.join(dir, 'manifest.json');
        const { size } = fs.statSync(file);
        if (size > MANIFEST_MAX_BYTES)
            return { problem: `manifest.json is ${size} bytes, over ${MANIFEST_MAX_BYTES}` };
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        /* Recovered: the result carries the problem for the caller to report. */
        return {
            problem: `unreadable manifest.json (${e instanceof Error ? e.message : String(e)})`,
        };
    }
    /* before the schema: an older core can't read a newer manifest's shape (SETTINGS-147) */
    const tooNew = minSdkProblemOfRaw(raw, coreSdk) ?? contractProblemOfRaw(raw);
    if (tooNew) return { problem: tooNew };
    const parsed = PluginManifestSchema.safeParse(raw);
    if (parsed.success) return { manifest: parsed.data };
    const { issues } = parsed.error;
    const told = issues.slice(0, ISSUES_TOLD).map(i => `${i.path.join('.')} ${i.message}`);
    const more = issues.length > told.length ? `; and ${issues.length - told.length} more` : '';
    return { problem: `invalid manifest: ${told.join('; ')}${more}` };
}

/* The live code's bytes, and the asset code's when there is some, each as it was hashed. */
function pinnedCode(
    dir: string,
    manifest: PluginManifest,
    code: { file: string; sha256: string },
): { live: Uint8Array; assetBytes: Uint8Array | null } | string {
    const live = pinnedFile(dir, code);
    if (typeof live === 'string') return live;
    const assetBytes = manifest.assets ? pinnedFile(dir, manifest.assets) : null;
    return typeof assetBytes === 'string' ? assetBytes : { live, assetBytes };
}

export interface InspectedPlugin {
    manifest: PluginManifest;
    /** the live code running in its sandbox, as the core uses it */
    live: PluginModule;
    /** the asset code, its WebAssembly, and the games it extracts for (jobs load it again per
     * run) */
    assets: { code: string; sha256: string; wasm: WasmFile[]; games: string[] } | null;
    /** the games it carries registry data for (`registry/games/<gameId>/`) */
    registryGames: string[];
    /** those games' registry manifests, as checked */
    registryManifests: Record<string, GameManifest>;
    /** things that don't stop it loading (built for other core versions) */
    warnings: string[];
    /** a plugin by game: its games are opened one at a time, when found running or asked for
     * their pack, and nothing of its code ran at its load (GAMECODE-07) */
    byGame?: ByGamePlugin;
    /** the hash of what `describe` said, which a reopen must meet again (PLUGINLOAD-23); a plugin
     * by game has none: each game says its own when it is opened */
    describedSha256: string | null;
    /** frees the live code's sandbox (a few MB): call it once the plugin is no longer used, or
     * right away when it was only inspected */
    dispose: () => void;
}

export interface InspectOptions {
    /** the core version it will run in; others it was tested with become a warning */
    coreVersion: string;
    log: (line: string) => void;
    /** the clock the sandboxes' budgets are kept by (milliseconds, monotonic by default); a test
     * passes its own */
    now?: () => number;
    /** each failure of the plugin's live code, as a record (docs/specs/reports.md), and what
     * the plugin's error said, for the PC's own page alone (REPORTS-26), and the call it
     * failed in: a failed `poll` stops the game's reading (REPORTS-25) */
    onProblem?: (
        record: ProblemRecord,
        said: string | undefined,
        call: SandboxCall,
        goesOn: boolean,
    ) => void;
    /** what the plugin may spend, kept by whoever opens it again and again (PLUGINLOAD-21) */
    limits?: PluginLimits;
    /** told what the live code's `describe` said, as text, the moment it said it: a caller that opens the plugin
     * on another thread sends it on, and builds the plugin's packs and sources from it (`describedModule`) */
    onDescribed?: (text: string) => void;
    /** an engine for the look at the asset code, which the caller drops after: what that code fills
     * isn't kept for as long as the plugin is loaded. With none, the live code's. */
    assetEngine?: QuickJSWASMModule;
}

const assetEngineOf = (quickJs: QuickJSWASMModule, opts: InspectOptions) =>
    opts.assetEngine ?? quickJs;

/* what the live code's load is given of the inspection's options */
function liveOptionsOf(
    opts: InspectOptions,
): Pick<InspectOptions, 'log' | 'now' | 'onProblem' | 'limits' | 'onDescribed'> {
    const { log, now, onProblem, limits, onDescribed } = opts;
    return {
        log,
        ...(now ? { now } : {}),
        ...(onProblem ? { onProblem } : {}),
        ...(limits ? { limits } : {}),
        ...(onDescribed ? { onDescribed } : {}),
    };
}

function loadLive(
    quickJs: QuickJSWASMModule,
    manifest: PluginManifest,
    {
        code,
        log,
        now,
        onProblem,
        limits,
        onDescribed,
    }: { code: string } & Pick<
        InspectOptions,
        'log' | 'now' | 'onProblem' | 'limits' | 'onDescribed'
    >,
) {
    const plugin = { id: manifest.id, version: manifest.version, sdkApi: manifest.sdkApi };
    const sandbox = new PluginSandbox(quickJs, code, manifest.id, {
        log,
        ...(now ? { now } : {}),
        ...(limits ? { limits } : {}),
        ...(onProblem
            ? {
                  onProblem: (problem, said, call, goesOn) =>
                      onProblem({ source: 'plugin', plugin, problem }, said, call, goesOn),
              }
            : {}),
    });
    try {
        const text = sandbox.describeText();
        onDescribed?.(text);
        const description = sandbox.parseDescription(text);
        const problem = describedProblem(manifest, description);
        if (!problem) {
            const describedSha256 = createHash('sha256').update(text).digest('hex');
            return { module: sandbox.module(description), sandbox, describedSha256 };
        }
        sandbox.dispose();
        return problem;
    } catch (e) {
        sandbox.dispose();
        throw e;
    }
}

function loadAssets(
    quickJs: QuickJSWASMModule,
    manifest: PluginManifest,
    {
        code,
        wasm,
        log,
        now,
    }: { code: string | null; wasm: WasmFile[] } & Pick<InspectOptions, 'log' | 'now'>,
) {
    if (!manifest.assets || code === null) return null;
    const inputs = new InputSet([]);
    const sandbox = new AssetSandbox(quickJs, {
        name: manifest.id,
        code,
        inputs,
        log,
        wasm,
        forGames: true,
        ...(now ? { now } : {}),
    });
    try {
        const games = sandbox.games();
        const listed = new Set(manifest.games.map(g => g.id));
        const stray = games.filter(g => !listed.has(g));
        return stray.length
            ? `its asset code covers games its manifest doesn't list (${stray.join(', ')})`
            : { code, sha256: manifest.assets.sha256, wasm, games };
    } finally {
        sandbox.dispose();
        inputs.close();
    }
}

/** Everything the core checks before running a plugin; the reason it can't, as a string. */
export function inspectPlugin(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
    opts: InspectOptions,
): InspectedPlugin | string {
    if (manifest.sdkApi !== SDK_API) {
        return `built for plugin contract ${manifest.sdkApi}, this core speaks ${SDK_API}`;
    }
    if (manifest.code === undefined) return inspectByGame(quickJs, dir, manifest, opts);
    const pinned = pinnedCode(dir, manifest, manifest.code);
    if (typeof pinned === 'string') return pinned;
    const { live, assetBytes } = pinned;
    const wasm = loadWasm(dir, manifest);
    if (typeof wasm === 'string') return wasm;
    const registry = inspectPluginRegistry(dir, manifest);
    if (typeof registry === 'string') return registry;
    const warnings = manifest.testedWith.includes(opts.coreVersion)
        ? []
        : [
              `${manifest.id} ${manifest.version} wasn't tested with core ${opts.coreVersion} (tested: ${manifest.testedWith.join(', ') || 'none'}); it may not work`,
          ];
    const clock = opts.now ? { now: opts.now } : {};
    const loadedLive = loadLive(quickJs, manifest, { code: textOf(live), ...liveOptionsOf(opts) });
    if (typeof loadedLive === 'string') return loadedLive;
    let assets: ReturnType<typeof loadAssets>;
    try {
        assets = loadAssets(assetEngineOf(quickJs, opts), manifest, {
            code: assetBytes === null ? null : textOf(assetBytes),
            wasm,
            log: opts.log,
            ...clock,
        });
    } catch (e) {
        loadedLive.sandbox.dispose();
        throw e;
    }
    if (typeof assets === 'string') {
        loadedLive.sandbox.dispose();
        return assets;
    }
    return {
        manifest,
        live: loadedLive.module,
        assets,
        registryGames: registry.games,
        registryManifests: registry.manifests,
        warnings,
        describedSha256: loadedLive.describedSha256,
        dispose: () => loadedLive.sandbox.dispose(),
    };
}

/** What a plugin by game holds in place of one running sandbox. */
export interface ByGamePlugin {
    /** the games of the plugin that are open now, and how a game is opened */
    games: OpenGames;
    /** each game's pin categories as its manifest holds them, for the map builds */
    pinCategories: Map<string, PinCategory[]>;
}

export function inspectByGame(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
    opts: InspectOptions,
): InspectedPlugin | string {
    for (const game of manifest.games) {
        const hashed = pinnedFile(dir, liveFileFor(manifest, game.id));
        if (typeof hashed === 'string') return `${game.id}: ${hashed}`;
    }
    const assetBytes = manifest.assets ? pinnedFile(dir, manifest.assets) : null;
    if (typeof assetBytes === 'string') return assetBytes;
    const wasm = loadWasm(dir, manifest);
    if (typeof wasm === 'string') return wasm;
    const registry = inspectPluginRegistry(dir, manifest);
    if (typeof registry === 'string') return registry;
    const facts = manifest.games.flatMap(g =>
        (g.live?.sources ?? []).map(s => SourceFactsShape.parse(s)),
    );
    const problem = undeclaredBuilds(manifest, facts) ?? factsProblem(facts);
    if (problem) return `its manifest's facts: ${problem}`;
    const clock = opts.now ? { now: opts.now } : {};
    const assets = loadAssets(assetEngineOf(quickJs, opts), manifest, {
        code: assetBytes === null ? null : textOf(assetBytes),
        wasm,
        log: opts.log,
        ...clock,
    });
    if (typeof assets === 'string') return assets;
    const made = byGameOf(quickJs, { dir, manifest }, opts);
    const tested = manifest.testedWith.includes(opts.coreVersion);
    return {
        manifest,
        live: made.live,
        assets,
        registryGames: registry.games,
        registryManifests: registry.manifests,
        warnings: tested
            ? []
            : [
                  `${manifest.id} ${manifest.version} wasn't tested with core ${opts.coreVersion} (tested: ${manifest.testedWith.join(', ') || 'none'}); it may not work`,
              ],
        byGame: made.byGame,
        describedSha256: null,
        dispose: made.dispose,
    };
}

/** What a plugin by game holds once its files are checked: its games, opened one at a time, and its sources.
 * Nothing of its code runs here (GAMECODE-07); a caller that checked the files elsewhere makes this alone. */
export function byGameOf(
    quickJs: QuickJSWASMModule,
    { dir, manifest }: { dir: string; manifest: PluginManifest },
    opts: Pick<InspectOptions, 'log' | 'now' | 'onProblem'>,
): { live: PluginModule; byGame: ByGamePlugin; dispose: () => void } {
    const games = new OpenGames(
        quickJs,
        { dir, manifest },
        {
            log: opts.log,
            ...(opts.now ? { now: opts.now } : {}),
            ...(opts.onProblem ? { onProblem: opts.onProblem } : {}),
        },
    );
    const sources: GamePlugin[] = sourcesByGame(manifest, games);
    const pinCategories = new Map(
        manifest.games.flatMap(g =>
            g.live
                ? [[g.id, g.live.pinCategories.map(c => PinCategorySchema.parse(c))] as const]
                : [],
        ),
    );
    return {
        live: { id: manifest.id, packs: [], sources },
        byGame: { games, pinCategories },
        dispose: () => games.dispose(),
    };
}

/** What a reopen gives back: the plugin's module and what frees its engine's sandbox. */
export interface ReopenedLive {
    module: PluginModule;
    sandbox: Pick<PluginSandbox, 'dispose'>;
}

/** A plugin's live code opened again, from the files as they are now (PLUGINLOAD-23): the manifest on
 * disk is the one the load kept, the code and every module match their hashes and run those very
 * bytes, and `describe` says what it said at the load. A plugin by game is opened for one game
 * (`gameId`), through `openGame`, whose file is checked the same way. Anything else is the reason
 * it is refused. */
export function openPluginLive(
    quickJs: QuickJSWASMModule,
    dir: string,
    kept: { manifest: PluginManifest; describedSha256: string | null; gameId?: string },
    opts: Pick<InspectOptions, 'log' | 'now' | 'onProblem'> & {
        limits: PluginLimits;
        /** the core's sdk version, for the manifest's `minSdk`: a test gives its own */
        sdkVersion?: string;
    },
): ReopenedLive | string {
    const onDisk = readPluginManifest(dir, opts.sdkVersion);
    if ('problem' in onDisk) return `its manifest changed: ${onDisk.problem}`;
    if (JSON.stringify(onDisk.manifest) !== JSON.stringify(kept.manifest))
        return 'its manifest changed since it was loaded';
    if (!kept.manifest.code) return openGameLive(quickJs, dir, kept, opts);
    const live = pinnedFile(dir, kept.manifest.code);
    if (typeof live === 'string') return live;
    const wasm = loadWasm(dir, kept.manifest);
    if (typeof wasm === 'string') return wasm;
    const opened = loadLive(quickJs, kept.manifest, { code: textOf(live), ...opts });
    if (typeof opened === 'string') return opened;
    if (opened.describedSha256 !== kept.describedSha256) {
        opened.sandbox.dispose();
        return 'its describe() says something else than it did when it was loaded';
    }
    return { module: opened.module, sandbox: opened.sandbox };
}

/* One game of a plugin by game, opened by its own file (GAMECODE-10): the manifest it is checked
 * against is the one already compared with the disk. */
function openGameLive(
    quickJs: QuickJSWASMModule,
    dir: string,
    kept: { manifest: PluginManifest; gameId?: string },
    opts: Pick<InspectOptions, 'log' | 'now' | 'onProblem'> & { limits: PluginLimits },
): ReopenedLive | string {
    const { gameId } = kept;
    guardNotNull(gameId, `${kept.manifest.id} is a plugin by game: opening it takes a game`);
    const opened = openGame(quickJs, { dir, manifest: kept.manifest, gameId }, opts);
    if (typeof opened === 'string') return opened;
    return { module: opened.live, sandbox: { dispose: opened.dispose } };
}
