import type { ChildProcess, SpawnOptions } from 'node:child_process';
import type { GameWatch } from './remote-check-games.mjs';

export const GAME_POLL_MS: number;
export const KILL_GRACE_MS: number;
export const LAPTOP_CLOSED: 'the laptop closed the connection';
export interface GroupRun {
    status: number;
    signal: NodeJS.Signals | null;
    ended: string | undefined;
    wasPaused: boolean;
    pausedMs: number;
}
export function runGroup(
    command: readonly string[],
    opts: {
        cwd: string;
        env: NodeJS.ProcessEnv;
        out(chunk: string | Buffer): void;
        watchFor(signalGroup: (signal: NodeJS.Signals) => void): GameWatch;
        abandoned(): boolean;
        budgetMs: number;
        silenceMs?: number;
        onSilence?(reported: ReadonlySet<string>): string[];
    },
    deps?: {
        spawn?: (cmd: string, args: readonly string[], options: SpawnOptions) => ChildProcess;
        now?: () => number;
        kill?: (pid: number, signal: NodeJS.Signals) => void;
        pollMs?: number;
        graceMs?: number;
    },
): Promise<GroupRun>;
