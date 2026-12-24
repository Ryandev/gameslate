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
export type Committer = (repo: string, paths: string[], message: string, logFd: number) => number;
export interface SyncPart {
    from: string;
    to: string;
    files: readonly string[] | undefined;
    targetOf: (file: string) => string;
}
export function commitMessage(message: string, trailers: readonly string[]): string;
export function checkAndCommitArgv(message: string, paths: readonly string[]): string[];
export function runCheckAndCommit(
    repo: string,
    paths: string[],
    message: string,
    logFd: number,
): number;
export function commitAndPush(
    repo: string,
    paths: string[],
    message: string,
    committer?: Committer,
): string;
export function syncRepo(options: {
    repo: string;
    templateDir: string;
    parts: readonly SyncPart[];
    earlierOf: (file: string) => readonly string[];
    write: boolean;
    commit?: { message: string; committer?: Committer };
}): { lines: string[]; stale: number };
