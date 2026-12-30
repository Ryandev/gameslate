export type CopyState = 'same' | 'missing' | 'older' | 'edited';
export const ENTRY_POINTS: ReadonlyMap<string, string>;
export function filesUnder(dir: string): string[];
export function classify(
    template: string,
    copy: string | undefined,
    earlier: readonly string[],
): CopyState;
/* a template file's name in the repo, and its text as the repo holds it */
interface Placing {
    targetOf?: (file: string) => string;
    fill?: (text: string, repoDir: string) => string;
}
export function planRepo(
    templateDir: string,
    repoDir: string,
    earlierOf: (file: string) => readonly string[],
    options?: { files?: readonly string[] } & Placing,
): { file: string; state: CopyState }[];
export function withoutSkipped(repos: readonly string[], skipped: ReadonlySet<string>): string[];
export function applyPlan(
    templateDir: string,
    repoDir: string,
    plan: readonly { file: string; state: CopyState }[],
    options?: Placing,
): string[];
export function pluginReposIn(parent: string): string[];
export type Committer = (repo: string, paths: string[], message: string, logFd: number) => number;
export type GitResult = { status: number | null; stdout: string; stderr: string };
export type GitRunner = (repo: string, args: string[], stdio?: unknown) => GitResult;
export interface SyncPart {
    from: string;
    to: string;
    files: readonly string[] | undefined;
    targetOf: (file: string) => string;
    /* a part read from elsewhere than the template: the core's own copies */
    base?: string;
    earlierOf?: (file: string) => readonly string[];
    fill?: (text: string, repoDir: string) => string;
}
export function filledPart(copies: ReadonlyArray<readonly [string, string]>): SyncPart;
export function copiesPart(options: {
    base: string;
    copies: ReadonlyArray<readonly [string, string]>;
    earlierOf: (file: string) => readonly string[];
}): SyncPart;
export function driftLines(options: {
    repo: string;
    templateDir: string;
    companions: ReadonlyArray<readonly [string, string]>;
}): string[];
export function targetRepos(argv: readonly string[], discovered: () => string[]): string[];
export interface StatusEntry {
    tracked: boolean;
    path: string;
}
export function commitMessage(message: string, trailers: readonly string[]): string;
export function checkAndCommitArgv(message: string, paths: readonly string[]): string[];
export function valuesOf(argv: readonly string[], flag: string): string[];
export function skippedRepos(argv: readonly string[]): Set<string>;
export function statusEntries(repo: string, git?: GitRunner): StatusEntry[];
export function pushTarget(
    repo: string,
    git?: GitRunner,
): { kind: 'ready'; branch: string } | { kind: 'refused'; why: string };
export function pushArgv(branch: string): string[];
export function runCheckAndCommit(
    repo: string,
    paths: string[],
    message: string,
    logFd: number,
): number;
export function commitAndPush(options: {
    repo: string;
    paths: string[];
    message: string;
    branch: string;
    committer?: Committer;
    git?: GitRunner;
}): string;
interface SyncOptions {
    repo: string;
    templateDir: string;
    parts: readonly SyncPart[];
    earlierOf: (file: string) => readonly string[];
    write: boolean;
    commit?: { message: string; committer?: Committer; git?: GitRunner };
    companions?: ReadonlyArray<readonly [string, string]>;
}
export function syncRepo(options: SyncOptions): { lines: string[]; stale: number };
export function syncRepoReported(options: SyncOptions): { lines: string[]; stale: number };
