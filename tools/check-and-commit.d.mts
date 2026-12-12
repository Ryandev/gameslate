import type { SpawnSyncOptions } from 'node:child_process';

type Run = (cmd: string, args: readonly string[], env?: Record<string, string>) => number;
type Spawn = (
    cmd: string,
    args: readonly string[],
    options: SpawnSyncOptions,
) => { status: number | null; error?: Error; stdout?: string | Buffer | null };

export const CHECKED_TREE_ENV: 'GAMESLATE_CHECKED_TREE';
export const COMMIT_PATHS_ENV: 'GAMESLATE_COMMIT_PATHS';
export function parseArgs(argv: readonly string[]): { message: string; paths: string[] } | string;
export function checkAndCommit(
    commit: { message: string; paths: readonly string[] },
    run: Run,
    readTree: (paths: readonly string[]) => string | undefined,
    onDisk: (path: string) => boolean,
): { committed: true } | { committed: false; reason: string };
export function exitStatus(result: { status: number | null; error?: Error }): number;
export function inheritedRunner(spawn: Spawn): Run;
export function readCommitTree(paths: readonly string[], spawn: Spawn): string | undefined;
export function treeWasChecked(
    checkedTree: string | undefined,
    ownTree: string | undefined,
): boolean;
export function hookMaySkip(
    checkedTree: string | undefined,
    readOwnTree: () => string | undefined,
): boolean;
