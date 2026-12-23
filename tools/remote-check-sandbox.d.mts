import type { RunArgs, RunnerLayout } from './remote-check-runner.mjs';

export const COMMIT_PATHS_ENV: 'GAMESLATE_COMMIT_PATHS';
export function checkEnv(
    layout: RunnerLayout,
    args: Pick<RunArgs, 'runId' | 'commitPaths'>,
): Record<string, string>;
export function sandboxed(
    layout: RunnerLayout,
    args: Pick<RunArgs, 'repo' | 'runId'>,
    command: readonly string[],
): string[];
