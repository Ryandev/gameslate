export interface TakenPlace {
    kind: string;
    start: number;
    end: number;
    to: string;
}
export interface RenamePlan {
    edits: { file: string; to: string; text: string }[];
    moves: { from: string; to: string }[];
    counts: Record<string, number>;
    unknown: string[];
}
export const RULES: [kind: string, old: RegExp, to: string][];
export function sortPlaces(
    text: string,
    kept?: ReadonlySet<number>,
): { taken: TakenPlace[]; unknown: number[] };
export function unkeptQuotes(text: string, kept?: ReadonlySet<number>): number[];
export function ownersLeft(
    text: string,
    taken: readonly { start: number; end: number }[],
    spans?: readonly { start: number; end: number }[],
): number[];
export function planRename(root: string, env?: NodeJS.ProcessEnv): RenamePlan;
export function renameRepo(
    root: string,
    options?: { env?: NodeJS.ProcessEnv; dryRun?: boolean; finish?: boolean },
): Promise<RenamePlan>;
