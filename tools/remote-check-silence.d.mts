export const SILENCE_LIMIT_MS: number;
export const MAX_NAMED_FILES: number;
export const MAX_RUNNING_FILES: number;
export function silentFor(a: {
    now: number;
    lastOutputAt: number;
    pausedMs: number;
    pausedMsAtOutput: number;
}): number;
export function decideSilence(a: { silentForMs: number; paused: boolean; limitMs: number }): {
    kind: 'stop' | 'continue';
};
export function reportedFile(line: string): string | undefined;
export function unreportedFiles(
    all: readonly string[],
    reported: ReadonlySet<string>,
): { named: string[]; more: number };
export function readHangs(file: string): Record<string, number>;
export function recordHangs(file: string, files: readonly string[]): string[];
export function silenceTracker(a: {
    now: () => number;
    watch: { pausedMs(): number; isPaused(): boolean };
    limitMs: number;
}): {
    reported: Set<string>;
    heard(chunk: string | Buffer): void;
    check(): { kind: 'stop' | 'continue' };
};
export function testFilesOf(cwd: string): string[];
export function silenceLines(a: {
    cwd: string;
    hangsFile: string;
    reported: ReadonlySet<string>;
    limitMs?: number;
}): string[];
export function silenceOptions(a: { cwd: string; hangsFile: string }): {
    silenceMs: number;
    onSilence(reported: ReadonlySet<string>): string[];
};
export function endedOf(
    result: { attempts?: ReadonlyArray<{ ended?: string }>; status?: number },
    leaseLapsed: boolean,
    closed?: boolean,
): string | undefined;
export function silenceMessage(a: {
    limitMs: number;
    named: readonly string[];
    more: number;
    repeats: readonly string[];
}): string[];
