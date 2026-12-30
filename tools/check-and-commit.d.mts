import type { SpawnSyncOptions } from 'node:child_process';

type Run = (cmd: string, args: readonly string[], env?: Record<string, string>) => number;
type Spawn = (
    cmd: string,
    args: readonly string[],
    options: SpawnSyncOptions,
) => { status: number | null; error?: Error; stdout?: string | Buffer | null };

export const CHECKED_TREE_ENV: 'MABEL_CHECKED_TREE';
export const COMMIT_PATHS_ENV: 'MABEL_COMMIT_PATHS';
export const UNTOLD_CHANGE: string;
export const REMOTE_FLAG: '--remote';
export const WORKER_ENV: 'MABEL_CHECK_AND_COMMIT_WORKER';
export function isWorker(env: Record<string, string | undefined>, ppid?: number): boolean;
export function shouldSupervise(
    parsed: ReturnType<typeof parseArgs>,
    env: Record<string, string | undefined>,
    platform?: NodeJS.Platform,
    ppid?: number,
): boolean;
export function parseArgs(
    argv: readonly string[],
): { message: string; paths: string[]; remote: boolean } | string;
export function unknownPathProblem(
    paths: readonly string[],
    known: (path: string) => boolean,
): string | undefined;
export function ignoredPathProblem(
    paths: readonly string[],
    ignored: (path: string) => boolean,
): string | undefined;
export function isUntrackedIgnored(path: string, spawn: Spawn): boolean;
export function gitKnowsPath(path: string, spawn: Spawn): boolean;
export type Verdict = { passed: true } | { passed: false; reason: string };
/** A check: `tree` is what will be committed, on `head`, both as read before the check. */
export type Check = (target: {
    paths: readonly string[];
    tree: string | undefined;
    head: string | undefined;
}) => Verdict;
export function localCheck(run: Run): Check;
export function checkAndCommit(
    commit: { message: string; paths: readonly string[]; check?: Check },
    run: Run,
    git: {
        readTree: (paths: readonly string[], base?: string) => string | undefined;
        readHead: () => string | undefined;
    },
    onDisk: (path: string) => boolean,
): { committed: true } | { committed: false; reason: string };
export function exitStatus(result: { status: number | null; error?: Error }): number;
export function inheritedRunner(spawn: Spawn): Run;
export function readHead(spawn: Spawn): string | undefined;
export function identityProblem(message: string, spawn: Spawn): string | undefined;
export function readCommitTree(
    paths: readonly string[],
    spawn: Spawn,
    base?: string,
): string | undefined;
export function treeWasChecked(
    checkedTree: string | undefined,
    ownTree: string | undefined,
): boolean;
export function hookMaySkip(
    checkedTree: string | undefined,
    readOwnTree: () => string | undefined,
): boolean;
