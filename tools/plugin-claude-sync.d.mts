export type CopyState = 'same' | 'missing' | 'older' | 'edited';
export const ENTRY_POINTS: ReadonlyMap<string, string>;
export function filesUnder(dir: string): string[];
export function classify(
    template: string,
    copy: string | undefined,
    earlier: readonly string[],
): CopyState;
export function planRepo(
    templateDir: string,
    repoDir: string,
    earlierOf: (file: string) => readonly string[],
    options?: { files?: readonly string[]; targetOf?: (file: string) => string },
): { file: string; state: CopyState }[];
export function applyPlan(
    templateDir: string,
    repoDir: string,
    plan: readonly { file: string; state: CopyState }[],
    targetOf?: (file: string) => string,
): string[];
export function pluginReposIn(parent: string): string[];
