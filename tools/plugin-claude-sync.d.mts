export type CopyState = 'same' | 'missing' | 'older' | 'edited';
export function filesUnder(dir: string): string[];
export function classify(
    template: string,
    copy: string | undefined,
    earlier: readonly string[],
): CopyState;
export function planRepo(
    templateDir: string,
    repoClaudeDir: string,
    earlierOf: (file: string) => readonly string[],
): { file: string; state: CopyState }[];
export function applyPlan(
    templateDir: string,
    repoClaudeDir: string,
    plan: readonly { file: string; state: CopyState }[],
): string[];
