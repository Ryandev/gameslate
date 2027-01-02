import { Bytes, guard, packViewsFor, type GameState, type PackViews } from '@mabelguide/sdk';
import { PluginSandbox } from '@mabelguide/sdk/assets-core';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { DEMO_PLUGIN } from './demoPlugin.js';
import type { EngineMemory } from './engineMemory.js';

/**
 * The plugin's live code, run in the SDK's sandbox (the one the daemon runs, node-free core)
 * over the engine's memory (docs/specs/demo-page.md, DEMO-23). The plugin gets `readMemory` and
 * nothing else; its state and its views come out as data, checked by the sandbox's own schemas.
 */
export interface LiveRun {
    /** the plugin's reading of the game now, or null when this tick has none */
    poll(): { state: GameState; views: PackViews | null } | null;
    /**
     * What went wrong since the last call, or null: a limit the plugin broke or a fault of its
     * own (the sandbox records them and answers null, which alone would look like "no reading").
     * Asked after each poll, so the page can say why the app stopped following the game. A limit
     * whose fresh start comes with the very next poll is held back until that one fails (DEMO-76).
     */
    takeProblem(): string | null;
    dispose(): void;
}

/** The plugin could not start yet (the engine has not set up what it reads): worth asking again. */
export class NotYetError extends Error {}

export interface LiveRunOptions {
    quickJs: QuickJSWASMModule;
    code: string;
    memory: EngineMemory;
    log: (line: string) => void;
    now?: () => number;
}

/**
 * How long one reading may take here (DEMO-79). The PC's limit, 1 s of work, keeps a plugin somebody
 * installed from holding up a game; this page runs one pinned plugin of our own, and a visitor's
 * busy computer went past it with nothing wrong. Below the sandbox's FAR_OVER_MS, so a call that
 * still runs over counts as a stall, whose first fresh start comes at once.
 */
const DEMO_CALL_MS = 1500;

/** The engine's memory as the sandbox reads a game's. */
const asGameMemory = (memory: EngineMemory): GameMemory => ({
    buildId: memory.buildId,
    commandLine: memory.commandLine,
    moduleBase: memory.moduleBase,
    read: (address, length) => {
        const bytes = memory.read(address, length);
        return bytes ? new Bytes(bytes) : null;
    },
    isValidRange: (address, length) => memory.isValidRange(address, length),
    resolveSymbol: name => memory.resolveSymbol(name),
    refreshMappings: () => undefined,
});

/** Starts the plugin over the engine; throws, with a reason, when it cannot (no silent fallback). */
export function startLiveRun(opts: LiveRunOptions): LiveRun {
    const { memory, log } = opts;
    let problem: string | null = null;
    const sandbox = new PluginSandbox(opts.quickJs, opts.code, DEMO_PLUGIN, {
        log,
        callMs: DEMO_CALL_MS,
        ...(opts.now ? { now: opts.now } : {}),
        onProblem: (found, said) => {
            problem = `${found.kind}${said ? `: ${said}` : ''}`;
            log(`plugin problem: ${JSON.stringify(found)}`);
        },
    });
    try {
        const module = sandbox.module(sandbox.describe());
        const source = module.sources.find(s => s.supportedBuildIds.has(memory.buildId));
        guard(
            source,
            `the plugin does not read this engine build (${memory.buildId.slice(0, 12)}…)`,
        );
        const open = () => source.createSession(asGameMemory(memory));
        let session = open();
        /* why nothing reads now, or null: a session that never opened has only its source to ask */
        const off = () => (session ? session.switchedOff?.() : source.switchedOff?.()) ?? null;
        /* one that broke a limit as it started gets its fresh start from the polls (DEMO-76) */
        if (!session && !off()) {
            throw new NotYetError(
                'the plugin could not start over the engine (a global it needs is missing)',
            );
        }
        const pack = module.packs.find(p => p.id === source.gameId);
        /* a problem whose fresh start is due at once: said only if that doesn't read either */
        let unsaid: string | null = null;
        const viewsOf = (state: GameState): PackViews | null => {
            try {
                return pack ? packViewsFor(pack, state, {}) : null;
            } catch (e) {
                /* Reported: the good state is kept; the bad views are said */
                problem = `views: ${e instanceof Error ? e.message : String(e)}`;
                return null;
            }
        };
        return {
            poll() {
                /* a busy computer alone can break the time limit: a new session gets the plugin a
                 * fresh runtime once the sandbox's own restart budget allows one, as on the PC */
                const before = off();
                if (before ? before.retryInMs === 0 : !session) {
                    unsaid = problem ?? unsaid;
                    problem = null;
                    session?.close();
                    session = open();
                }
                const state = session?.poll() ?? null;
                const reading = state && { state, views: viewsOf(state) };
                const after = off();
                if (after?.retryInMs === 0) {
                    unsaid = problem ?? unsaid;
                    problem = null;
                } else {
                    if (after || !session) problem ??= unsaid;
                    unsaid = null;
                }
                return reading;
            },
            takeProblem: () => {
                const found = problem;
                problem = null;
                return found;
            },
            dispose: () => {
                session?.close();
                sandbox.dispose();
            },
        };
    } catch (e) {
        sandbox.dispose();
        throw e;
    }
}
