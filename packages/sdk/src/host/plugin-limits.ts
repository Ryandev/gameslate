import { ReadBudget } from './read-budget.js';
import { RestartBudget } from './restart-budget.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';

/* the window the read budget is counted in */
export const READ_WINDOW_MS = 1000;

/*
 * What a plugin may spend, held by the plugin and handed to each sandbox opened for it, so closing
 * a sandbox and opening another renews none of it (GAMECODE-18). Whoever opens a plugin's sandbox
 * makes one and hands the same one to every sandbox of that plugin; with none handed, a sandbox
 * makes its own, which is the one-file plugin of today (GAMECODE-08).
 */
export class PluginLimits {
    readonly restarts = new RestartBudget();
    /** each game's last failed start as logged: a reader asks again at every poll */
    readonly startFailures = new Map<string, string>();
    private reads = PluginLimits.newReadBudget();

    constructor(
        /** the most memory one WebAssembly module of the plugin may have: still each module's own,
         * not yet a sum over the plugin's sandboxes (GAMECODE-20 is only partly built) */
        readonly wasmMemoryBytes: number = SANDBOX_LIMITS.wasmMemoryBytes,
    ) {}

    get readBudget(): ReadBudget {
        return this.reads;
    }

    /** a fresh runtime after a restart starts its reads again */
    renewReads(): void {
        this.reads = PluginLimits.newReadBudget();
    }

    private static newReadBudget(): ReadBudget {
        return new ReadBudget(SANDBOX_LIMITS.readBytesPerSecond, READ_WINDOW_MS);
    }
}
