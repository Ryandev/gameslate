import type { RunArgs, RunnerLayout } from './remote-check-runner.mjs';

export function makeRunnerFolders(layout: RunnerLayout): void;
export const KEEP_CACHES: number;
export function RUN_REF(runId: string): string;
export const LAST_BASE_REF: string;
export const CACHE_IN_USE_MS: number;
export function mtimeOf(file: string): number | undefined;
export function cacheKey(run: string, commit: string, env: NodeJS.ProcessEnv): string | undefined;
export function installedPaths(root: string): string[];
export function restoreCache(cacheDir: string, run: string): boolean;
export function saveCache(cacheDir: string, run: string): void;
export function pruneCaches(repoCaches: string, wallNow?: number): void;
export function prepareWorkdir(
    layout: RunnerLayout,
    args: RunArgs,
    io: {
        env: NodeJS.ProcessEnv;
        say(line: string): void;
        step(
            command: readonly string[],
            options: { network: boolean },
        ): Promise<{ status: number }>;
    },
): Promise<{ kind: 'ready'; tree: string } | { kind: 'failed'; why: string }>;
export const FETCH_COMMAND: readonly string[];
export const INSTALL_COMMAND: readonly string[];
export function resetWorkdir(
    layout: RunnerLayout,
    args: RunArgs,
    env: NodeJS.ProcessEnv,
): string | undefined;
export const STALE_RUN_REF_MS: number;
export function pruneRunRefs(mirror: string, wallNow: number, env?: NodeJS.ProcessEnv): string[];
export function cleanUp(
    layout: RunnerLayout,
    args: RunArgs,
    env: NodeJS.ProcessEnv,
    say: (line: string) => void,
): void;
export function removeWorkdir(layout: RunnerLayout, args: RunArgs, env?: NodeJS.ProcessEnv): void;
export function prepareMirror(
    layout: RunnerLayout,
    repo: string,
    init?: (dir: string) => void,
): void;
export const STALE_NEW_MIRROR_MS: number;
