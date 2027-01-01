import { isPluginByGame, liveFileFor } from '../plugin-package/live-file.js';
import type { PluginManifest } from '../plugin-package/manifest.js';
import { PluginSandbox, LIVE_ENGINE_MAX_BYTES, loadQuickJs } from './live-sandbox.js';
import type { WasmFile } from './wasm-host.js';
import { loadWasm } from './load-wasm.js';
import { OPEN_GAME_MEMORY_BYTES } from './open-game.js';
import { pinnedFile, textOf } from './pinned-file.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';

/*
 * How much memory opening a plugin's live code takes (PLUGINLOAD-35). The app gives it an engine of
 * `LIVE_ENGINE_MAX_BYTES` and, in it, a heap; `validate` wants room left in both, for a plugin grows
 * with every game and reading the game takes memory too. Found by opening it in less: what an engine
 * grew to says more than it needs, since it grows in leaps.
 */

/** The most of either limit that opening a plugin may take. */
export const ROOM_SHARE = 0.85;

const MB = 1024 * 1024;

interface OpenedIn {
    engineBytes: number;
    heapBytes: number;
}

/* whether the code loads and describes itself in that much. The clock stands still: this is about
 * memory, and a busy machine changes nothing. */
async function opensIn(
    { code, id, wasm }: { code: string; id: string; wasm: readonly WasmFile[] },
    { engineBytes, heapBytes }: OpenedIn,
): Promise<boolean> {
    const engine = await loadQuickJs({ maxBytes: engineBytes });
    let sandbox: PluginSandbox | undefined;
    try {
        sandbox = new PluginSandbox(engine, code, id, {
            log: () => {},
            now: () => 0,
            wasm,
            memoryBytes: heapBytes,
        });
        /* what it said is not read here: that it could say it is the answer */
        void sandbox.describeText();
        return true;
    } catch {
        /* Recovered: that it doesn't open in so much is the answer; the caller has seen it open in more. */
        return false;
    } finally {
        sandbox?.dispose();
    }
}

/* the fewest MB it opens in, between one it doesn't open in and one it does */
async function fewestMb(
    range: { tooFew: number; enough: number },
    opens: (mb: number) => Promise<boolean>,
): Promise<number> {
    let { tooFew, enough } = range;
    while (enough - tooFew > 1) {
        const middle = Math.floor((tooFew + enough) / 2);
        if (await opens(middle)) enough = middle;
        else tooFew = middle;
    }
    return enough;
}

const ONE_FILE_ADVICE =
    'Give each game a file of its own (a plugin by game), so that only the game being played is opened; or leave out what no page shows.';
const BY_GAME_ADVICE = 'Leave out what no page shows, or make it in the asset code.';

/**
 * Each file of live code that takes more than `ROOM_SHARE` of a limit to open: how much it needs, the
 * limit, and what to do. A file that doesn't open within the limits at all is left out: what the load
 * costs (load-cost.ts) and the core's own checks name it.
 */
export async function loadRoomProblems(dir: string, manifest: PluginManifest): Promise<string[]> {
    const wasm = loadWasm(dir, manifest);
    if (typeof wasm === 'string') return [];
    const isByGame = isPluginByGame(manifest);
    const limits = {
        engineBytes: LIVE_ENGINE_MAX_BYTES,
        heapBytes: isByGame ? OPEN_GAME_MEMORY_BYTES : SANDBOX_LIMITS.memoryBytes,
    };
    const problems: string[] = [];
    /* a plugin's one file is the same for every game */
    for (const { id } of isByGame ? manifest.games : manifest.games.slice(0, 1)) {
        const bytes = pinnedFile(dir, liveFileFor(manifest, id));
        if (typeof bytes === 'string') continue;
        const live = { code: textOf(bytes), id: manifest.id, wasm };
        const opens = (given: Partial<OpenedIn>) => opensIn(live, { ...limits, ...given });
        if (!(await opens({}))) continue;
        for (const kind of ['engineBytes', 'heapBytes'] as const) {
            const most = limits[kind] * ROOM_SHARE;
            if (await opens({ [kind]: most })) continue;
            const range = { tooFew: Math.floor(most / MB), enough: limits[kind] / MB };
            const needs = await fewestMb(range, mb => opens({ [kind]: mb * MB }));
            const what = kind === 'engineBytes' ? 'memory' : 'memory for its own data';
            problems.push(
                `opening ${isByGame ? id : 'the plugin'} takes ${needs} MB of ${what}. The app gives it ${limits[kind] / MB} MB, and validate wants at most ${Math.floor(most / MB)} taken, so that there is room to read the game and to grow. ${isByGame ? BY_GAME_ADVICE : ONE_FILE_ADVICE}`,
            );
            /* one cause: what fills the engine fills the heap in it */
            break;
        }
    }
    return problems;
}
