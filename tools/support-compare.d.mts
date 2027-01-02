export const SIMILAR_AT: number;
export interface CompareGame {
    source: string;
    gameId: string;
    title: string;
    features: { id: string; state: string; note: string }[];
}
export interface CompareFinding {
    feature: string;
    note: string;
    marks: Record<string, string[]>;
}
export interface Compared {
    findings: CompareFinding[];
    compared: number;
}
export interface Gathered {
    games: CompareGame[];
    unread: string[];
}
export function similarity(left: string, right: string): number;
export function readRecord(text: string, source: string): CompareGame;
export function compareRecords(games: readonly CompareGame[]): Compared;
export function reportLines(result: Compared, read: Gathered): string[];
export function recordPaths(paths: readonly string[]): { records: string[]; tables: string[] };
export function readFolder(dir: string): Gathered;
export function readRelease(
    pin: { id: string; repo: string; version: string },
    gh: (args: string[]) => string,
): Gathered;
export function gather(options: {
    pins: readonly { id: string; repo: string; version: string }[];
    dirs: readonly string[];
    offline: boolean;
    distDir: string;
    gh: (args: string[]) => string;
}): Gathered;
