import { Bytes, packViewsFor, type GameState, type PackViews } from '@gameslate/sdk';
import { PluginSandbox } from '@gameslate/sdk/assets-core';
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
     * Asked after each poll, so the page can say why the app stopped following the game.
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
}

/** Starts the plugin over the engine; throws, with a reason, when it cannot (no silent fallback). */
export function startLiveRun(opts: LiveRunOptions): LiveRun {
    const { memory, log } = opts;
    let problem: string | null = null;
    const sandbox = new PluginSandbox(opts.quickJs, opts.code, DEMO_PLUGIN, {
        log,
        onProblem: (found, said) => {
            problem = `${found.kind}${said ? `: ${said}` : ''}`;
            log(`plugin problem: ${JSON.stringify(found)}`);
        },
    });
    try {
        const module = sandbox.module(sandbox.describe());
        const source = module.sources.find(s => s.supportedBuildIds.has(memory.buildId));
        if (!source)
            throw new Error(
                `the plugin does not read this engine build (${memory.buildId.slice(0, 12)}…)`,
            );
        const session = source.createSession({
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
        if (!session) {
            throw new NotYetError(
                'the plugin could not start over the engine (a global it needs is missing)',
            );
        }
        const pack = module.packs.find(p => p.id === source.gameId);
        return {
            poll() {
                const state = session.poll();
                if (!state) return null;
                try {
                    return { state, views: pack ? packViewsFor(pack, state, {}) : null };
                } catch (e) {
                    /* the good state is kept; the bad views are said */
                    problem = `views: ${e instanceof Error ? e.message : String(e)}`;
                    return { state, views: null };
                }
            },
            takeProblem: () => {
                const found = problem;
                problem = null;
                return found;
            },
            dispose: () => {
                session.close();
                sandbox.dispose();
            },
        };
    } catch (e) {
        sandbox.dispose();
        throw e;
    }
}
