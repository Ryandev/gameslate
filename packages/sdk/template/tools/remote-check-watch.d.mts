import type { Readable } from 'node:stream';

export const CANCEL_TIMEOUT_MS: number;
export function watchForStop(stdin: Readable, cancel: () => void): Promise<void>;
export function sendCancel(
    pc: string,
    runner: string,
    runId: string,
    spawn?: (cmd: string, args: string[], options: object) => { status: number | null },
): number | null;
export const BEAT_TIMEOUT_MS: number;
export function startBeats(
    beat: () => Promise<unknown> | undefined,
    timers?: {
        setTimer(fn: () => void, ms: number): unknown;
        clearTimer(handle: unknown): void;
    },
): () => void;
export function sendBeat(
    pc: string,
    runner: string,
    runId: string,
    spawn?: (
        cmd: string,
        args: string[],
        options: { stdio: string; timeout: number },
    ) => { on(event: string, fn: (code: number | null) => void): unknown },
): Promise<number | null>;
