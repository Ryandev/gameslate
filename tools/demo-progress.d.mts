import type { Reached } from './demo-reach.mjs';

export const KEPT_ENV: 'MABEL_DEMO_KEPT';
export const PROGRESS_FILE: '.cache/demo-progress.json';
export const BUILT_DIRS: readonly string[];
export const STOP_HEARD_MS: number;
export const WEBKIT_ANSWER_MS: number;
export function buildSum(root: string, dirs?: readonly string[]): string;
export interface WebkitUse {
    inUse(part: string | undefined): boolean;
    answers(): Promise<boolean>;
}
interface WatchedContext {
    once(event: 'close', heard: () => void): unknown;
    close(): Promise<void>;
}
export function watchWebkit(
    browser: {
        newContext: (options?: object) => Promise<WatchedContext>;
        isConnected(): boolean;
    },
    answerMs?: number,
): WebkitUse;
export interface Kept {
    build?: string;
    passed?: { name: string; reach: Reached[]; checks: number }[];
}
export function readKept(env?: Record<string, string | undefined>): Kept | undefined;
export interface DemoPart {
    name: string;
    run(): Promise<void>;
}
export function demoProgress(run: {
    parts: readonly string[];
    build?: string;
    kept?: Kept;
    webkit: WebkitUse;
    write(text: string): void;
    say?(line: string): void;
    /** ends once a run being stopped would have been heard; a test gives its own, never a short time */
    stopHeard?(): Promise<void>;
}): DemoProgress;
export interface DemoProgress {
    rebuilt: boolean;
    kept: string[];
    stop(): void;
    checked(): void;
    checksMade(): number;
    failed(line: string): void;
    failedAfter(line: string): void;
    everyPartPassed(): boolean;
    part(part: DemoPart): DemoPart;
    settled(): Promise<void>;
    closeWebkit(close: () => Promise<void>): Promise<string[]>;
}
export function progressHere(
    root: string,
    parts: readonly DemoPart[],
    webkit: WebkitUse,
    signals?: { add(stop: () => Promise<void> | void): () => void },
): DemoProgress;
export function writeProgress(root: string, text: string): void;
