import type { supportGroups } from '../../packages/sdk/src/game-support/support-stars.js';
import type { SupportData } from './support.mjs';
/** What the app was asked: `readsEmulators`, whether it reads emulators' games on Windows. */
export interface AppReads {
    readsEmulators: boolean;
}
export interface GameRow {
    version: string;
    system: string;
    runsIn: string;
    level: 'ok' | 'mid' | 'off';
    tested: string;
}
export interface GameEntry {
    slug: string;
    plugin: string;
    gameId: string;
    title: string;
    gameTitle: string;
    system: string;
    runsIn: string;
    emulator: boolean;
    links: readonly (readonly [label: string, url: string])[];
    stars: number;
    groups: ReturnType<typeof supportGroups>;
    played: boolean;
    rows: GameRow[];
    windows: 'In testing' | 'Missing';
    proton: boolean;
    /** What of it the Mabel on offer can't bring yet (SITE-53). */
    needsNext: 'all' | 'some' | '';
}
export const SYSTEMS: readonly string[];
export const CHECKED_ON_SCREEN: readonly string[];
export function siteGames(
    support: SupportData,
    app: AppReads,
): {
    systems: { system: string; entries: GameEntry[] }[];
    entries: GameEntry[];
    count: number;
    today: number;
};
export function clashIn(
    support: SupportData,
    app: AppReads,
): { first: GameEntry; second: GameEntry; holds: boolean } | undefined;
export function readOn(entry: Pick<GameEntry, 'windows' | 'proton'>): string;
export function windowsPcGames(
    support: SupportData,
): { name: string; gameId: string; versions: string[] }[];
export function inWords(list: readonly string[]): string;
export function windowsReads(support: SupportData, app: AppReads): string;
