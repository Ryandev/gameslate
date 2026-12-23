import type { GroupRun } from './remote-check-group.mjs';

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
}
export type RunnerArgs =
    | RunArgs
    | { kind: 'ping' }
    | { kind: 'prepare'; repo: string }
    | { kind: 'result'; runId: string };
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
    log(runId: string): string;
    logs: string;
    headless: string;
}
export function runnerLayout(root: string): RunnerLayout;
export function prepareMirror(layout: RunnerLayout, repo: string): void;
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
