export const SIMILAR_AT: number;
export const USAGE: string;
export interface CompareGame {
    source: string;
    plugin: string;
    origin: string;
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
    games: number;
    notes: string[];
}
export interface Gathered {
    games: CompareGame[];
    unread: string[];
}
type Gh = (args: string[]) => string;
type Pin = { id: string; repo: string; version: string };
export function similarity(left: string, right: string): number;
export function readRecord(
    text: string,
    source: string,
    plugin?: string,
    origin?: string,
): CompareGame;
export function settleGames(games: readonly CompareGame[]): {
    games: CompareGame[];
    notes: string[];
};
export function compareRecords(games: readonly CompareGame[]): Compared;
export function reportLines(result: Compared, read: { unread: string[] }): string[];
export function recordPaths(paths: readonly string[]): { records: string[]; tables: string[] };
export function readFolder(dir: string, plugin: string, origin?: string): Gathered;
export function readRelease(pin: Pin, gh: Gh): Gathered;
export function pluginOfDir(dir: string, pins: readonly Pin[]): string;
export function gather(options: {
    pins: readonly Pin[];
    dirs: readonly string[];
    offline: boolean;
    distDir: string;
    gh: Gh;
}): Gathered;
export function parseArgs(
    args: readonly string[],
): { dirs: string[]; offline: boolean } | { error: string };
export function run(
    args: readonly string[],
    deps: { pins: readonly Pin[]; distDir: string; gh: Gh; log: (line: string) => void },
): number;
