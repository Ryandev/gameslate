import type { GroupRun } from './remote-check-group.mjs';
import type { SentPlugin } from './remote-check-plugins.mjs';

export const CHECK_BUDGET_MS: number;
export const KEEP_RESULTS_MS: number;
export const ORPHAN_AGE_MS: number;
export const LOST_CONNECTION_STATUS: 255;
export const CHECK_COMMAND: readonly string[];
export interface RunArgs {
    kind: 'run';
    repo: string;
    runId: string;
    base: string;
    commit: string;
    tree: string;
    commitPaths: string;
    job: 'check' | 'demo' | 'demo-local';
    /* a demo's, read from stdin after parsing */
    wsPath?: string;
    /* a demo-local's: the unreleased builds, read the same way */
    plugins?: SentPlugin[];
}
export type RunnerArgs =
    | RunArgs
    | { kind: 'ping' }
    | { kind: 'prepare'; repo: string }
    | { kind: 'result' | 'shots' | 'socket' | 'cancel'; runId: string };
export function parseRunnerArgs(argv: readonly string[]): RunnerArgs | string;
export interface RunnerLayout {
    root: string;
    node: string;
    shims: string;
    corepack: string;
    yarnGlobal: string;
    gitconfig: string;
    mirror(repo: string): string;
    runs: string;
    run(runId: string): string;
    homes: string;
    home(runId: string): string;
    tmps: string;
    tmp(runId: string): string;
    cache(repo: string): string;
    slots: string;
    result(runId: string): string;
    results: string;
    pids: string;
    pid(runId: string): string;
    cancelled(runId: string): string;
    lease(runId: string): string;
    log(runId: string): string;
    logs: string;
    headless: string;
    browsers: string;
    sockets: string;
    socket(runId: string): string;
    presets: string;
    runsPresets: string;
    runPresets(runId: string): string;
    shots(runId: string): string;
    hangs(repo: string): string;
}
export function runnerLayout(root: string): RunnerLayout;
export function readResult(layout: RunnerLayout, runId: string): string | undefined;
export function waitForNoGame(deps: {
    gameNow(): string | undefined;
    sleep(ms: number): Promise<void>;
    say(line: string): void;
    abandoned(): boolean;
}): Promise<boolean>;
export function checkOnceMoreAfterPause(
    step: (command: readonly string[]) => Promise<GroupRun>,
    io: { say(line: string): void; abandoned(): boolean; reset(): string | undefined },
    command?: readonly string[],
): Promise<GroupRun[]>;
export function pruneOld(dirs: readonly string[], wallNow: number): void;
export function removeOrphans(
    layout: RunnerLayout,
    isLive: (runId: string) => boolean,
    wallNow: number,
): void;
export function watchForAbandon(
    proc: { on(signal: NodeJS.Signals, listener: () => void): unknown },
    stdout: { on(event: 'error', listener: (e: NodeJS.ErrnoException) => void): unknown },
    log: (line: string) => void,
): () => boolean;
export function exitStatusFor(status: number): number;
export function resultRecord(
    args: Pick<RunArgs, 'runId' | 'job'>,
    result: {
        status: number;
        tree?: string;
        attempts: readonly {
            status: number;
            signal: string | null;
            ended?: string;
            pausedMs: number;
        }[];
        demo?: string;
        shots?: number;
        builds?: { id: string; version: string }[];
        ended?: string;
    },
): string;
export function demoOnce(
    step: (command: readonly string[]) => Promise<import('./remote-check-group.mjs').GroupRun>,
    io: { say(line: string): void },
    command: readonly string[],
): Promise<import('./remote-check-group.mjs').GroupRun[]>;
