export const SUPPORT_JSON: string;
export const SEEN_HOW: Record<string, string>;
export interface SupportBuild {
    id: string;
    label: string;
    verification: string;
}
export interface SupportGame {
    gameId: string;
    title: string;
    displayName?: string;
    source: 'record' | 'readme';
    path: string;
    builds: SupportBuild[];
    features: {
        yes: string[];
        partial: Record<string, string>;
        no: string[];
        na: string[];
    };
    playthrough?: string;
    links?: { label: string; url: string }[];
}
export interface SupportData {
    release: string;
    plugins: { id: string; repo: string; version: string; games: SupportGame[] }[];
}
export function isVersion(text: string): boolean;
export function readSupport(env?: Record<string, string | undefined>): SupportData;
