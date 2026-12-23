import type { RunArgs, RunnerLayout } from './remote-check-runner.mjs';

export const COMMIT_PATHS_ENV: 'GAMESLATE_COMMIT_PATHS';
export const WEBKIT_SOCKET_ENV: 'GAMESLATE_DEMO_WEBKIT_SOCKET';
export const WEBKIT_PATH_ENV: 'GAMESLATE_DEMO_WEBKIT_PATH';
export function checkEnv(
    layout: RunnerLayout,
    args: Pick<RunArgs, 'runId' | 'commitPaths'>,
): Record<string, string>;
export function demoEnv(
    layout: RunnerLayout,
    args: Pick<RunArgs, 'runId' | 'wsPath'>,
): Record<string, string | undefined>;
export function sandboxed(
    layout: RunnerLayout,
    args: Pick<RunArgs, 'repo' | 'runId'>,
    command: readonly string[],
    options?: {
        network?: boolean;
        demo?: boolean;
        entry?: (dir: string) => SystemEntry;
        uid?: number;
        gid?: number;
    },
): string[];
export type SystemEntry =
    { kind: 'link'; target: string } | { kind: 'dir' } | { kind: 'other' } | { kind: 'none' };
export const SYSTEM_LINKS: readonly string[];
export const SANDBOX_LAN: string;
export const PROBE_RUN: string;
export function probeSandbox(
    layout: RunnerLayout,
    spawn?: (
        cmd: string,
        args: readonly string[],
        options: { encoding: 'utf8'; env: Record<string, string> },
    ) => { status: number | null; signal?: NodeJS.Signals | null; stdout: string; stderr: string },
): string | undefined;
export function probeVerdict(stdout: string, uid: number, layout: RunnerLayout): string | undefined;
