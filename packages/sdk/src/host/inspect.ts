import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { PluginManifestSchema, SDK_API, type PluginManifest } from '../plugin-package/manifest.js';
import { contractProblemOfRaw, minSdkProblemOfRaw } from '../plugin-package/min-sdk.js';
import type { PluginModule } from '../plugin/index.js';
import { AssetSandbox, InputSet } from './asset-sandbox.js';
import { describedProblem, factsProblem, undeclaredBuilds } from './described-problem.js';
import { PluginSandbox } from './live-sandbox.js';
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

export function readPluginManifest(dir: string, coreSdk?: string): ManifestResult {
    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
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
    const issues = parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ');
    return { problem: `invalid manifest: ${issues}` };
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
    onProblem?: (record: ProblemRecord, said: string | undefined, call: SandboxCall) => void;
}

function loadLive(
    quickJs: QuickJSWASMModule,
    manifest: PluginManifest,
    {
        code,
        wasm,
        log,
        now,
        onProblem,
    }: { code: string; wasm: readonly WasmFile[] } & Pick<
        InspectOptions,
        'log' | 'now' | 'onProblem'
    >,
) {
    const plugin = { id: manifest.id, version: manifest.version, sdkApi: manifest.sdkApi };
    const sandbox = new PluginSandbox(quickJs, code, manifest.id, {
        log,
        wasm,
        ...(now ? { now } : {}),
        ...(onProblem
            ? {
                  onProblem: (problem, said, call) =>
                      onProblem({ source: 'plugin', plugin, problem }, said, call),
              }
            : {}),
    });
    try {
        const description = sandbox.describe();
        const problem = describedProblem(manifest, description);
        if (!problem) return { module: sandbox.module(description), sandbox };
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
    const loadedLive = loadLive(quickJs, manifest, {
        code: textOf(live),
        wasm,
        log: opts.log,
        ...clock,
        ...(opts.onProblem ? { onProblem: opts.onProblem } : {}),
    });
    if (typeof loadedLive === 'string') return loadedLive;
    let assets: ReturnType<typeof loadAssets>;
    try {
        assets = loadAssets(quickJs, manifest, {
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
    const assets = loadAssets(quickJs, manifest, {
        code: assetBytes === null ? null : textOf(assetBytes),
        wasm,
        log: opts.log,
        ...clock,
    });
    if (typeof assets === 'string') return assets;
    const games = new OpenGames(
        quickJs,
        { dir, manifest },
        {
            log: opts.log,
            ...clock,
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
    const tested = manifest.testedWith.includes(opts.coreVersion);
    return {
        manifest,
        live: { id: manifest.id, packs: [], sources },
        assets,
        registryGames: registry.games,
        registryManifests: registry.manifests,
        warnings: tested
            ? []
            : [
                  `${manifest.id} ${manifest.version} wasn't tested with core ${opts.coreVersion} (tested: ${manifest.testedWith.join(', ') || 'none'}); it may not work`,
              ],
        byGame: { games, pinCategories },
        dispose: () => games.dispose(),
    };
}
