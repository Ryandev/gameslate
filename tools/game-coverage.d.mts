export const ENEMY_WORDS: RegExp;
export const GAPS: string[];
export interface CoverageRow {
    id: string;
    title: string;
    main: number;
    side: number;
    steps: number;
    refSections: number;
    refEntries: number;
    enemySections: { title: string; entries: number }[];
    enemyEntries: number;
    actorNotes: boolean;
    actorNotesRef: boolean;
    itemGuide: number;
    walkthroughChapters: number;
    collectibleSets: number;
    chips: number;
    chipLabels: string[];
    gaps: string[];
}
export interface CoverageGame {
    plugin: string;
    version: string;
    row: CoverageRow;
    limitations: string | null;
}
export function summarisePack(pack: unknown): CoverageRow;
export function gapsOf(row: Omit<CoverageRow, 'gaps'>): string[];
export function rankGames(games: CoverageGame[], first?: string[]): CoverageGame[];
export function limitationsOf(readme: string): string | null;
export function renderCoverage(
    games: CoverageGame[],
    meta: { first: string[]; generated: string },
): string;
export function parseArgs(argv: string[]): { first: string[]; check: boolean };
