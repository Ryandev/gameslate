import type { Reached } from './demo-reach.mjs';
import type { RunArgs, RunnerLayout } from './remote-check-runner.mjs';
import type { SentPlugin } from './remote-check-plugins.mjs';

export const MOST_RESUMES: number;
export const KEPT_ENV: 'MABEL_DEMO_KEPT';
export interface Failure {
    part?: string;
    line: string;
}
export interface Progress {
    build: string;
    rebuilt: boolean;
    parts: string[];
    started: string[];
    passed: { name: string; reach: Reached[]; checks: number; kept?: boolean }[];
    failed: Failure[];
    setAside: Failure[];
}
export interface KeptParts {
    build?: string;
    passed?: { name: string; reach: Reached[]; checks: number }[];
}
export interface Restart {
    run: string;
    /* 'unrecorded': the PC went down before it had a whole record */
    why: 'lease' | 'closed' | 'unrecorded';
    again: string[];
    setAside: Failure[];
}
export interface DemoRecord {
    status: number;
    ended?: string;
    attempts: { status?: number; ended?: string }[];
    restarts?: Restart[];
    kept?: KeptParts;
    progress?: Progress;
    /* the demo's own step couldn't be started or read back */
    broke?: string;
}
export function sumOfSent(plugins?: readonly SentPlugin[]): string | undefined;
export function whyNotResumable(record: DemoRecord): string | undefined;
export function sealed(record: object): string;
export function wholeRecord(text: string | undefined): DemoRecord | undefined;
export function writeRecord(file: string, text: string): void;
export function resumeFrom(
    args: RunArgs,
    record: string | undefined,
): { kept: KeptParts; restarts: Restart[] } | string;
export function sameThing(
    args: Pick<RunArgs, 'repo' | 'base' | 'commit' | 'tree' | 'job' | 'plugins'>,
): Record<string, string | undefined>;
export function keptEnv(args: { kept?: KeptParts }): Record<string, string>;
export function judgeParts(
    args: { kept?: KeptParts; restarts?: Restart[] },
    progress?: Progress,
): string | undefined;
export function takeShots(
    layout: Pick<RunnerLayout, 'shots'>,
    args: Pick<RunArgs, 'runId' | 'from'>,
): void;
export function restartLines(record: { restarts?: Restart[]; progress?: Progress }): string[];
export function resultRecord(
    args: Pick<RunArgs, 'runId' | 'job'> & Partial<RunArgs>,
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
        progress?: Progress;
        broke?: string;
    },
): string;
export function takeUp(
    layout: Pick<RunnerLayout, 'shots'>,
    args: RunArgs,
    record: string | undefined,
): string | undefined;
