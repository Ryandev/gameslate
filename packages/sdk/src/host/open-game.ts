import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { guardNotNull } from '../guard.js';
import { liveFileFor } from '../plugin-package/live-file.js';
import type { PluginManifest } from '../plugin-package/manifest.js';
import type { PluginModule } from '../plugin/index.js';
import { PackDataSchema } from '../pack/pack.js';
import { SourceFactsShape, type SandboxDescription } from '../sandbox-protocol.js';
import { PinCategorySchema } from '../catalogue/pin-categories.js';
import { describedProblem, factsProblem } from './described-problem.js';
import { loadWasm } from './load-wasm.js';
import { engineStopped } from './load-watch.js';
import { PluginSandbox, type PluginLimits } from './live-sandbox.js';
import { pinnedFile, textOf, type ReadFile } from './pinned-file.js';
import type { ProblemRecord } from '../problems.js';
import type { SandboxCall } from './sandbox-problems.js';

/*
 * Opens one game of a plugin by game (GAMECODE-10, 11): reads its file once, checks the bytes
 * against the hash the manifest pins, runs those same bytes in a sandbox, and checks what the file
 * describes against the manifest. The core decides when; a plugin can't ask to be opened.
 */

export interface OpenedGame {
    gameId: string;
    /** the plugin's module for this game alone: its one pack and its sources */
    live: PluginModule;
    /** its engine was stopped halfway through a plugin's code, so it runs nothing more (PLUGINLOAD-32) */
    isStopped: () => boolean;
    /** frees the game's sandbox */
    dispose: () => void;
}

/** What one open game of a plugin may have: the 32 MB a plugin gets, shared by its two open games (GAMECODE-19) */
export const OPEN_GAME_MEMORY_BYTES = 16 * 1024 * 1024;

export interface OpenGameOptions {
    log: (line: string) => void;
    /** the clock the sandbox's budgets are kept by */
    now?: () => number;
    /** each failure of the game's code, as a record, with what the plugin said for the PC's own page alone */
    onProblem?: (
        record: ProblemRecord,
        said: string | undefined,
        call: SandboxCall,
        goesOn: boolean,
    ) => void;
    /** the engine was stopped while the game's sandbox restarted (PLUGINLOAD-32) */
    onRestartStopped?: () => void;
    /** what the plugin may spend, shared by every sandbox opened for it (GAMECODE-18) */
    limits?: PluginLimits;
    /** how the file's bytes are read: a test counts the reads (GAMECODE-10) */
    readFile?: ReadFile;
}

/* The same value written with its keys in any order, so two descriptions compare by what they say */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (typeof value === 'object' && value !== null) {
        const keys = Object.keys(value).sort();
        return `{${keys.map(k => `${JSON.stringify(k)}:${canonical(Reflect.get(value, k))}`).join(',')}}`;
    }
    return JSON.stringify(value) ?? 'undefined';
}

/**
 * Why what a game's file describes isn't what its manifest holds, or null (GAMECODE-11): it is that
 * plugin, with exactly one pack and that pack is for this game, and its sources and the pack's pin
 * categories equal the manifest's facts. A sentence in the core's own words, led by the game's id:
 * nothing the plugin wrote is in it.
 */
export function openedGameProblem(
    manifest: PluginManifest,
    gameId: string,
    d: SandboxDescription,
): string | null {
    const live = manifest.games.find(g => g.id === gameId)?.live;
    guardNotNull(live, `${gameId} has no live file to compare with`);
    const refuse = (why: string) => `${gameId}: ${why}`;
    if (d.id !== manifest.id) return refuse('its file describes another plugin');
    const [only, ...more] = d.packs;
    if (only === undefined) return refuse('its file describes no pack');
    if (more.length > 0) return refuse('its file describes more than one pack');
    if (only.id !== gameId) return refuse("its file describes another game's pack");
    const limits = factsProblem(d.sources);
    if (limits) return refuse(limits);
    const said = d.sources.map(s => SourceFactsShape.parse(s));
    if (canonical(said) !== canonical(live.sources))
        return refuse("what its file says of its sources isn't what its manifest says");
    const pinCategories = PackDataSchema.parse(only).catalogue.pinCategories ?? [];
    const held = live.pinCategories.map(c => PinCategorySchema.parse(c));
    if (canonical(pinCategories) !== canonical(held))
        return refuse("its pack's pin categories aren't what its manifest says");
    return describedProblem(manifest, d);
}

/**
 * Opens `gameId`: its file's bytes are read once and the hashed bytes are the ones that run (a
 * file changed since the manifest was read is refused, never read a second time), then what the
 * file describes is checked. The reason it can't open, as a string (led by the game's id, or the
 * file's own name), or the opened game, whose `dispose` frees its sandbox.
 */
export function openGame(
    quickJs: QuickJSWASMModule,
    which: { dir: string; manifest: PluginManifest; gameId: string },
    opts: OpenGameOptions,
): OpenedGame | string {
    const { dir, manifest, gameId } = which;
    const { file, sha256 } = liveFileFor(manifest, gameId);
    const bytes = pinnedFile(dir, { file, sha256 }, opts.readFile);
    if (typeof bytes === 'string') return `${gameId}: ${bytes}`;
    const wasm = loadWasm(dir, manifest);
    if (typeof wasm === 'string') return wasm;
    const plugin = { id: manifest.id, version: manifest.version, sdkApi: manifest.sdkApi };
    const { onProblem, onRestartStopped, now, limits } = opts;
    const sandbox = new PluginSandbox(quickJs, textOf(bytes), manifest.id, {
        log: opts.log,
        game: gameId,
        memoryBytes: OPEN_GAME_MEMORY_BYTES,
        ...(now ? { now } : {}),
        ...(limits ? { limits } : {}),
        ...(onRestartStopped ? { onRestartStopped } : {}),
        ...(onProblem
            ? {
                  onProblem: (problem, said, call, goesOn) =>
                      onProblem({ source: 'plugin', plugin, problem }, said, call, goesOn),
              }
            : {}),
    });
    try {
        const description = sandbox.describe();
        const problem = openedGameProblem(manifest, gameId, description);
        if (problem) {
            sandbox.dispose();
            return problem;
        }
        return {
            gameId,
            live: sandbox.module(description),
            isStopped: () => engineStopped(quickJs),
            dispose: () => sandbox.dispose(),
        };
    } catch (e) {
        sandbox.dispose();
        throw e;
    }
}
