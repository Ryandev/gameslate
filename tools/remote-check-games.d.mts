export interface ProcessInfo {
    pid: number;
    ppid: number;
    exe: string;
    argv: string[];
}
export const GAME_EXECUTABLES: ReadonlySet<string>;
export const PAUSED_REPEAT_MS: number;
export function gameOf(p: Pick<ProcessInfo, 'exe' | 'argv'>): string | undefined;
export function findGame(
    processes: readonly ProcessInfo[],
    ours: ReadonlySet<number>,
): string | undefined;
export function listProcesses(): ProcessInfo[];
export function ppidOf(stat: string): number;
export function findHeadlessGame(
    dir: string,
    commOf?: (pid: number) => string | undefined,
): string | undefined;
export interface GameWatch {
    tick(): void;
    isPaused(): boolean;
    wasPaused(): boolean;
    pausedMs(): number;
}
export function gameWatch(deps: {
    findGame(): string | undefined;
    signalGroup(signal: NodeJS.Signals): void;
    now(): number;
    log(line: string): void;
}): GameWatch;
