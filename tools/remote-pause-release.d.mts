import type { SpawnOptions } from 'node:child_process';
import type { EventEmitter } from 'node:events';
import type { Marker, Markers } from './wait-for-quiet.mjs';

export interface PauseRelease {
    onLine(line: string): void;
    finish(): void;
}
/** What `runTee` uses of a child process: its output and its end. */
export interface TeeChild extends EventEmitter {
    stdout: EventEmitter;
}
export const PAUSED: RegExp;
export const RESUMED: RegExp;
export function pauseRelease(deps: {
    env: Record<string, string | undefined>;
    markers: Markers;
    isLive(marker: Marker): boolean;
    wallClock(): number;
}): PauseRelease;
export function runTee(input: {
    command: string[];
    spawnChild?: (cmd: string, args: string[], options: SpawnOptions) => TeeChild;
    out(text: string): void;
    release: PauseRelease;
}): Promise<number>;
export function releasingSpawn<Result>(
    spawnSync: (cmd: string, args: string[], options: unknown) => Result,
    helper: string,
): (cmd: string, args: string[], options: unknown) => Result;
