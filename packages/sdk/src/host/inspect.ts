import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { PluginManifestSchema, SDK_API, type PluginManifest } from '../plugin-package/manifest.js';
import { contractProblemOfRaw, minSdkProblemOfRaw } from '../plugin-package/min-sdk.js';
import type { PluginModule } from '../plugin/index.js';
import { ASSET_LIMITS, AssetSandbox, assetWasmFunctions, InputSet } from './asset-sandbox.js';
import { describedProblem } from './described-problem.js';
import { PluginSandbox, SANDBOX_LIMITS, type PluginLimits } from './live-sandbox.js';
import { wasmImportNames, wasmModuleProblem, type WasmFile } from './wasm-host.js';
import { inspectPluginRegistry } from './plugin-registry.js';
import type { GameManifest } from '../registry.js';
import type { ProblemRecord } from '../problems.js';
import type { SandboxCall } from './sandbox-problems.js';

/*
 * Checks a built plugin folder exactly as the Mabel core does before running it: the manifest
 * against its schema, the contract version, each code file and WebAssembly module against its
 * hash (and each module against the import allow-list, wasm-host.ts), then the live code and the
 * asset code loaded in their sandboxes and checked against what the manifest declares, and the
 * registry data it carries against its schemas (plugin-registry.ts).
 * The core's loader and `mabel-plugin validate` both use this.
 */

export type ManifestResult = { manifest: PluginManifest } | { problem: string };

export function readPluginManifest(dir: string): ManifestResult {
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
    const tooNew = minSdkProblemOfRaw(raw) ?? contractProblemOfRaw(raw);
    if (tooNew) return { problem: tooNew };
    const parsed = PluginManifestSchema.safeParse(raw);
    if (parsed.success) return { manifest: parsed.data };
    const issues = parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ');
    return { problem: `invalid manifest: ${issues}` };
}

/** A code file's bytes, or why it can't be trusted (missing, or not the file the manifest
 * hashed). */
function pinnedFile(
    dir: string,
    code: { file: string; sha256: string },
): Uint8Array<ArrayBuffer> | string {
    const file = path.join(dir, code.file);
    if (!fs.existsSync(file)) return `code file ${code.file} is missing`;
    const bytes = new Uint8Array(fs.readFileSync(file));
    const sha = createHash('sha256').update(bytes).digest('hex');
    return sha === code.sha256 ? bytes : `${code.file} doesn't match its hash`;
}

/* The live code's bytes, and the asset code's when there is some, each as it was hashed. */
function pinnedCode(
    dir: string,
    manifest: PluginManifest,
): { live: Uint8Array; assetBytes: Uint8Array | null } | string {
    const live = pinnedFile(dir, manifest.code);
    if (typeof live === 'string') return live;
    const assetBytes = manifest.assets ? pinnedFile(dir, manifest.assets) : null;
    return typeof assetBytes === 'string' ? assetBytes : { live, assetBytes };
}

/* The text of a code file whose bytes were hashed: the bytes that run are the bytes that were
 * hashed (WINGAME-02), never a second read of the file. */
const textOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString('utf8');

/* What the plugin's modules may import and how much memory they may start with: asset code's
 * allow-list when it has asset code (live code's is empty), checked again per sandbox when a
 * module is instantiated. */
function wasmAllowance(manifest: PluginManifest) {
    if (!manifest.assets)
        return { allowed: new Set<string>(), maxMemoryBytes: SANDBOX_LIMITS.wasmMemoryBytes };
    const none = new InputSet([]);
    try {
        const allowed = wasmImportNames(assetWasmFunctions(none));
        return { allowed, maxMemoryBytes: ASSET_LIMITS.wasmMemoryBytes };
    } finally {
        none.close();
    }
}

/** The plugin's WebAssembly modules, each matching its hash and the allow-list, or why not. */
function loadWasm(dir: string, manifest: PluginManifest): WasmFile[] | string {
    const { allowed, maxMemoryBytes } = wasmAllowance(manifest);
    const modules: WasmFile[] = [];
    for (const entry of manifest.wasm ?? []) {
        const bytes = pinnedFile(dir, entry);
        if (typeof bytes === 'string') return bytes;
        const problem = wasmModuleProblem(bytes, allowed, maxMemoryBytes);
        if (problem) return `${entry.file}: ${problem}`;
        modules.push({ file: entry.file, bytes });
    }
    return modules;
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
    /** the hash of what `describe` said, which a reopen must meet again (PLUGINLOAD-23) */
    describedSha256: string;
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
    /** what the plugin may spend, kept by whoever opens it again and again (PLUGINLOAD-21) */
    limits?: PluginLimits;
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
        limits,
    }: { code: string; wasm: readonly WasmFile[] } & Pick<
        InspectOptions,
        'log' | 'now' | 'onProblem' | 'limits'
    >,
) {
    const plugin = { id: manifest.id, version: manifest.version, sdkApi: manifest.sdkApi };
    const sandbox = new PluginSandbox(quickJs, code, manifest.id, {
        log,
        wasm,
        ...(now ? { now } : {}),
        ...(limits ? { limits } : {}),
        ...(onProblem
            ? {
                  onProblem: (problem, said, call) =>
                      onProblem({ source: 'plugin', plugin, problem }, said, call),
              }
            : {}),
    });
    try {
        const text = sandbox.describeText();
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
    const pinned = pinnedCode(dir, manifest);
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
        ...(opts.limits ? { limits: opts.limits } : {}),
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
        describedSha256: loadedLive.describedSha256,
        dispose: () => loadedLive.sandbox.dispose(),
    };
}

/** A plugin's live code opened again, from the files as they are now (PLUGINLOAD-23): the manifest on
 * disk is the one the load kept, the code and every module match their hashes and run those very
 * bytes, and `describe` says what it said at the load. Anything else is the reason it is refused. */
export function openPluginLive(
    quickJs: QuickJSWASMModule,
    dir: string,
    kept: { manifest: PluginManifest; describedSha256: string },
    opts: Pick<InspectOptions, 'log' | 'now' | 'onProblem'> & { limits: PluginLimits },
): { module: PluginModule; sandbox: PluginSandbox } | string {
    const onDisk = readPluginManifest(dir);
    if ('problem' in onDisk) return `its manifest changed: ${onDisk.problem}`;
    if (JSON.stringify(onDisk.manifest) !== JSON.stringify(kept.manifest))
        return 'its manifest changed since it was loaded';
    const live = pinnedFile(dir, kept.manifest.code);
    if (typeof live === 'string') return live;
    const wasm = loadWasm(dir, kept.manifest);
    if (typeof wasm === 'string') return wasm;
    const opened = loadLive(quickJs, kept.manifest, { code: textOf(live), wasm, ...opts });
    if (typeof opened === 'string') return opened;
    if (opened.describedSha256 !== kept.describedSha256) {
        opened.sandbox.dispose();
        return 'its describe() says something else than it did when it was loaded';
    }
    return { module: opened.module, sandbox: opened.sandbox };
}
