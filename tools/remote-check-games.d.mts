export interface ProcessInfo {
    pid: number;
    ppid: number;
    /* stat's name and start time; a test's fakes may leave them out */
    comm?: string;
    sid?: number;
    start?: string;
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
export interface HeadlessRecord {
    pid: number;
    start: string | undefined;
}
export function classifyGames(
    processes: readonly ProcessInfo[],
    ours: ReadonlySet<number>,
    records: readonly HeadlessRecord[],
): { player: string | undefined; headless: string | undefined };
export function statFields(stat: string): { comm: string; sid: number; start: string };
export function runnerPids(processes: readonly ProcessInfo[], home: string): number[];
export function readHeadlessRecords(dir: string): HeadlessRecord[];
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
