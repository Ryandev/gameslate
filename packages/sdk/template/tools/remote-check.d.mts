import type { SpawnSyncOptions } from 'node:child_process';
import type { Check } from './check-and-commit.mjs';

type SpawnWatch = (
    cmd: string,
    args: readonly string[],
    options: object,
) => {
    on(event: 'error', listener: (e: Error) => void): unknown;
    unref(): void;
    stdin: {
        on(event: 'error', listener: () => void): unknown;
        unref(): void;
        end(text: string): void;
    };
};
type Ran = { status: number; stdout: string; why: string };
type Spawn = (
    cmd: string,
    args: readonly string[],
    options: SpawnSyncOptions,
) => {
    status: number | null;
    signal?: NodeJS.Signals | null;
    error?: Error;
    stdout?: string | Buffer | null;
};

export const REMOTE_ENV: 'MABEL_CHECK_REMOTE';
export const PC_ENV: 'MABEL_PC';
export const RUNNER_DIR_ENV: 'MABEL_RUNNER_DIR';
export const SHARED_RUNNER_DIR: string;
export function runnerDir(env: Record<string, string | undefined>): string;
export function runnerCommand(): string;
export const SSH_FAILED: 255;
export const SSH_OPTIONS: readonly string[];
export function mirrorPath(repo: string): string;
export function runRef(runId: string): string;
export function repoName(originUrl: string, topLevel: string): string;
export interface RemoteDeps {
    guard(runId: string): { done(): void };
    ssh(args: readonly string[], options: { stream: boolean }): Ran;
    git(args: readonly string[], env?: Record<string, string>): Ran;
    secretScan(range: string): Ran;
    pushUrl: string;
    repo: string;
    runId: string;
    log(line: string): void;
    pause(ms: number): void;
    fallback: Check;
}
export function ran(r: ReturnType<Spawn>): Ran;
export function endedByLease(deps: { ssh: RemoteDeps['ssh']; runId: string }): boolean;
export const LEASE_ENDED_REASON: string;
export function stoppedReason(deps: { ssh: RemoteDeps['ssh']; runId: string }): string | undefined;
export const SILENCE_ENDED_REASON: string;
export function remoteCheck(deps: RemoteDeps): Check;
export function remoteCheckFromEnv(
    fallback: Check,
    options?: { spawn?: Spawn; spawnWatch?: SpawnWatch; envFile?: string },
): Check;
export function localGit(
    spawn?: Spawn,
): (args: readonly string[], env?: Record<string, string>) => Ran;
export function findPcAndRepo(
    git: (args: readonly string[], env?: Record<string, string>) => Ran,
    envFile?: string,
): { pc: string; repo: string };
export function watchdogFor(
    pc: string,
    runId: string,
    log: (line: string) => void,
    spawn?: SpawnWatch,
): { done(): void };
