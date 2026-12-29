export const SUPPORT_JSON: string;
export const SEEN_HOW: Record<string, string>;
export const WINDOWS_SEEN: Record<string, { how: string; versions?: string[]; source: string }>;
export const WINDOWS_PC_GAMES: string;
export const LINUX_LATER: Record<string, readonly string[]>;
export const NOT_SEEN: string;
export interface SupportBuild {
    id: string;
    label: string;
    verification: string;
}
export interface SupportGame {
    gameId: string;
    title: string;
    path: string;
    builds: SupportBuild[];
}
export interface SupportData {
    release: string;
    plugins: { id: string; repo: string; version: string; games: SupportGame[] }[];
}
export interface SupportRow {
    gameId: string;
    title: string;
    builds: { label: string; how: string }[];
    windows: string;
}
export function readSupport(): SupportData;
export function supportRows(support: SupportData): {
    rows: SupportRow[];
    unseen: number;
    release: string;
};
