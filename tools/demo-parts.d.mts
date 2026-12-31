export const PARTS_ENV: 'MABEL_DEMO_PARTS';
export const MOST_AT_ONCE: number;
export const THREADS_PER_PART: number;
export const BYTES_PER_PART: number;
export function partsAtOnce(
    env?: Record<string, string | undefined>,
    machine?: { threads?: number; freeBytes?: number },
): number;
export function inTurns<T, R>(
    items: readonly T[],
    atOnce: number,
    work: (item: T) => Promise<R>,
): Promise<R[]>;
export function oneAtATime(): <R>(work: () => Promise<R>) => Promise<R>;
export const withClipboard: <R>(work: () => Promise<R>) => Promise<R>;
export function demoRun(run: {
    parts: readonly { name: string; run: () => Promise<void> }[];
    atOnce: number;
    failures: string[];
    close: () => Promise<readonly string[] | void>;
    heard?: (line: string) => void;
}): Promise<void>;
export function partsLine(parts: readonly unknown[], kept: readonly string[]): string;
export function verdict(end: () => void): Promise<void>;
export function runParts(
    parts: readonly { name: string; run: () => Promise<void> }[],
    atOnce: number,
    log?: (line: string) => void,
): Promise<string[]>;
