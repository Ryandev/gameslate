import type { Readable } from 'node:stream';

export const CANCEL_TIMEOUT_MS: number;
export function watchForStop(stdin: Readable, cancel: () => void): Promise<void>;
export function sendCancel(
    pc: string,
    runner: string,
    runId: string,
    spawn?: (cmd: string, args: readonly string[], options: object) => { status: number | null },
): number | null;
