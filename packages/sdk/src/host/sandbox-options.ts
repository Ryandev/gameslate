import type { PluginLimits } from './plugin-limits.js';
import type { OnProblem } from './sandbox-problems.js';

/** What whoever opens a plugin's sandbox may say about it. */
export interface SandboxOptions {
    log: (line: string) => void;
    now?: () => number;
    /** this thread's work by that clock; without one it counts both */
    worked?: () => number;
    /** each failure of the plugin's code, as a problem record (docs/specs/reports.md),
     * and what the plugin's own error said when it threw, for the PC's page alone
     * (REPORTS-26): never put in the record; and the call it failed in, since a failed
     * `poll` stops the game's reading (REPORTS-25) */
    onProblem?: OnProblem;
    /** how long one call may take, where the PC's own limit isn't the right one: the demo
     * page's (DEMO-79) */
    callMs?: number;
    /** what the plugin may spend, shared by every sandbox opened for it (GAMECODE-18);
     * one of its own when none is given */
    limits?: PluginLimits;
    /** the one game of a plugin by game this sandbox serves: its manifest id is on every
     * record of a fault that no session or pack named (GAMECODE-21) */
    game?: string;
    /** its engine was stopped as it restarted, which is no call's failure and so in no record */
    onRestartStopped?: () => void;
    /** the most memory its runtime may have: a plugin's open games get 16 MB each
     * (GAMECODE-19) */
    memoryBytes?: number;
}
