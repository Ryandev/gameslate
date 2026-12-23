type Git = (...args: string[]) => string;
export function conflictedFiles(git: Git, merge: string): Set<string>;
export function strayFiles(git: Git, merge: string): string[];
export function strayMerges(
    git: Git,
    main: string,
    head: string,
): { merge: string; files: string[] }[];
export function describe(found: readonly { merge: string; files: readonly string[] }[]): string;
