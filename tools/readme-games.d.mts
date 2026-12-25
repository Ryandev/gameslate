export const TABLE_START: string;
export const TABLE_END: string;
export const RUNS_IN: Record<string, string>;
export function supportedGames(repoRoot: string): Array<{
    title: string;
    system: string;
    pluginId: string;
    repo: string;
    version: string;
    runsIn: string | undefined;
}>;
export function gamesTable(repoRoot: string): string;
export function spliceGamesTable(readme: string, repoRoot: string): string;
export function writeGamesTable(repoRoot: string): void;
