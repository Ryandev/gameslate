import { Bytes, packViewsFor, type GameState, type PackViews } from '@gameslate/sdk';
import { PluginSandbox } from '@gameslate/sdk/assets-core';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { EngineMemory } from './engineMemory.js';

/**
 * The plugin's live code, run in the SDK's sandbox (the one the daemon runs, node-free core)
 * over the engine's memory (docs/specs/demo-page.md, DEMO-23). The plugin gets `readMemory` and
 * nothing else; its state and its views come out as data, checked by the sandbox's own schemas.
 */
export interface LiveRun {
    /** the plugin's reading of the game now, or null when this tick has none */
    poll(): { state: GameState; views: PackViews | null } | null;
    dispose(): void;
}

export interface LiveRunOptions {
    quickJs: QuickJSWASMModule;
    code: string;
    memory: EngineMemory;
    log: (line: string) => void;
}

/** Starts the plugin over the engine; throws, with a reason, when it cannot (no silent fallback). */
export function startLiveRun(opts: LiveRunOptions): LiveRun {
    const { memory, log } = opts;
    const sandbox = new PluginSandbox(opts.quickJs, opts.code, 'idtech1', {
        log,
        onProblem: problem => log(`plugin problem: ${JSON.stringify(problem)}`),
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
        if (!session)
            throw new Error(
                'the plugin could not start over the engine (a global it needs is missing)',
            );
        const pack = module.packs.find(p => p.id === source.gameId);
        return {
            poll() {
                const state = session.poll();
                if (!state) return null;
                return { state, views: pack ? packViewsFor(pack, state, {}) : null };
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
