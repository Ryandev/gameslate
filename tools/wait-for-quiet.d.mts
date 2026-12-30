import type { ProcessRow } from './stop-command.mjs';
import type { ChildProcess, SpawnOptions } from 'node:child_process';

export interface Marker {
    pid: number;
    /** /proc's start time of the process, null where there is no /proc */
    procStart: string | null;
    /** wall clock, ms: orders claims and is shown */
    startedAt: number;
    command: string;
    cwd: string;
}
export interface Markers {
    list(): Marker[];
    write(marker: Marker): void;
    remove(pid: number): void;
}
export interface QuietDeps {
    now(): number;
    wallClock(): number;
    sleep(ms: number): Promise<void>;
    /** null where it isn't measured (Windows) */
    loadAverage(): number | null;
    markers: Markers;
    isLive(marker: Marker): boolean;
    log(line: string): void;
    /** a reason, once whoever started us has gone; null while it is there */
    orphaned?(): string | null;
}
export interface QuietOptions {
    maxLoad: number;
    timeoutMin: number;
    wait: boolean;
    command: string[];
}

export const DEFAULT_MAX_LOAD: number;
export const DEFAULT_TIMEOUT_MIN: number;
export const POLL_MS: number;
export const REPEAT_MS: number;
export const HOLDER_ENV: string;
export const NO_WAIT: string;
export function signalStatus(signal: NodeJS.Signals): number;
export const QUIET_DIR_ENV: string;
export function markerDir(platform?: NodeJS.Platform, uid?: number): string;
export function ensureMarkerDir(dir: string, uid?: number): void;
export const GONE: string;
export function procStartOf(pid: number, platform?: NodeJS.Platform): string | null;
export function parseMarker(name: string, text: string): Marker;
export function pidExists(pid: number, kill?: (pid: number, signal: number) => unknown): boolean;
export function markerIsLive(
    marker: Marker,
    deps?: { exists?: (pid: number) => boolean; startOf?: (pid: number) => string | null },
): boolean;
export function readMarkers(dir: string): Marker[];
export function fileMarkers(dir: string): Markers;
export function busyReasons(input: {
    load: number | null;
    others: Marker[];
    maxLoad: number;
}): string[];
export function waitForQuiet(
    self: Marker,
    options: { maxLoad: number; timeoutMs: number },
    deps: QuietDeps,
): Promise<void>;
export function heldAbove(
    env: Record<string, string | undefined>,
    markers: Markers,
    isLive: (marker: Marker) => boolean,
): boolean;
export function parseArgs(argv: string[]): QuietOptions | string;
export const STOP_SIGNALS: NodeJS.Signals[];
export const STOP_GRACE_MS: number;
export const OUTER_EXTRA_MS: number;
export const STOP_GRACE_ENV: 'MABEL_STOP_GRACE_MS';
export const MIN_STOP_GRACE_MS: number;
export const MAX_STOP_GRACE_MS: number;
export const SECOND_STOP_KILL_MS: number;
export function stopGraceMs(env?: Record<string, string | undefined>): number;
export function outerGraceMs(env?: Record<string, string | undefined>): number;
export function isInteractive(stdin?: { isTTY?: boolean }, stdout?: { isTTY?: boolean }): boolean;
export function parentWatch(deps?: {
    platform?: NodeJS.Platform;
    readPpid?: () => number;
}): () => string | null;
export interface GroupedDeps {
    kill?: (pid: number, signal: NodeJS.Signals | 0) => unknown;
    platform?: NodeJS.Platform;
    graceMs?: number;
    sleep?: (ms: number) => Promise<void>;
    /** a person is at a terminal: the command stays in our group */
    interactive?: boolean;
    /** a reason once whoever started us has gone: stops the command */
    orphaned?: () => string | null;
    watchMs?: number;
    /** where stop signals come from (the process itself) */
    signalSource?: {
        on(event: string, listener: (signal: NodeJS.Signals) => void): unknown;
        off(event: string, listener: (signal: NodeJS.Signals) => void): unknown;
    };
    /** every process as pid and parent pid, null if unreadable */
    listProcesses?: () => ProcessRow[] | null;
    /** pass a second stop signal down first, SIGKILL after secondKillMs */
    forwardSecondStop?: boolean;
    secondKillMs?: number;
}
type SpawnChild = (cmd: string, args: string[], options: SpawnOptions) => ChildProcess;
export function runGrouped(
    command: string[],
    options?: GroupedDeps & { env?: Record<string, string>; spawnChild?: SpawnChild },
): Promise<number>;
export function runHolding(
    command: string[],
    holder?: number,
    spawnChild?: SpawnChild,
    deps?: GroupedDeps,
): Promise<number>;
