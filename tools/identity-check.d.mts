import type { SpawnSyncOptions } from 'node:child_process';

type Spawn = (
    cmd: string,
    args: readonly string[],
    options: SpawnSyncOptions,
) => {
    status: number | null;
    error?: Error;
    stdout?: string | Buffer | null;
    stderr?: string | Buffer | null;
};

export type Identity = { name: string; email: string };
export type Part = 'name' | 'email' | 'name and email together';
export type Problem = { role: string; parts: Part[]; sha?: string; identity?: Identity };
export type Checked = { kind: 'checked'; problems: Problem[] } | { kind: 'failed'; reason: string };

export const MAILMAP_FILE: '.mailmap';
export const TOOL_FILE: 'tools/identity-check.mjs';
export const CLAUDE_EMAIL: 'noreply@anthropic.com';
export const CLAUDE_NAME_PATTERN: RegExp;
export const GITHUB_MADE_COMMIT_COMMITTER: Identity;
export const DEPENDABOT_AUTHOR: Identity;
export function parseMailmap(text: string): Identity[];
export function parseIdentity(text: string): Identity | undefined;
export function isDeclared(identity: Identity, declared: readonly Identity[]): boolean;
export function undeclaredParts(identity: Identity, declared: readonly Identity[]): Part[];
export function commitProblems(
    commit: { author: Identity; committer: Identity; trailers: readonly Identity[] },
    declared: readonly Identity[],
    options?: { ours?: readonly Identity[] },
): Problem[];
export function parseTrailers(message: string): Identity[];
export function parseLog(output: string): Array<{
    sha: string;
    author: Identity;
    committer: Identity;
    trailers: Identity[];
}>;
export function checkRange(
    range: string,
    declared: readonly Identity[],
    spawn?: Spawn,
    cwd?: string,
): Checked;
export function checkForkRange(
    range: string,
    declared: readonly Identity[],
    spawn?: Spawn,
    cwd?: string,
): Checked;
export type PullRequest = {
    merged_at?: string | null;
    head?: { repo?: { full_name: string } | null };
    base?: { ref?: string; repo?: { default_branch?: string } };
};
export function isMergedForkPull(pull: PullRequest, repository: string): boolean;
export function githubPullsLookup(
    env?: Record<string, string | undefined>,
    fetchImpl?: (
        url: string,
        init: { headers: Record<string, string> },
    ) => Promise<{ status: number; json(): Promise<unknown> }>,
): (sha: string) => Promise<PullRequest[]>;
export function checkMergedForkRange(
    range: string,
    declared: readonly Identity[],
    options: {
        lookup: (sha: string) => Promise<readonly PullRequest[]>;
        repository: string;
        spawn?: Spawn;
        cwd?: string;
    },
): Promise<Checked>;
export function checkPendingIdentity(
    declared: readonly Identity[],
    spawn?: Spawn,
    cwd?: string,
): Checked;
export function checkMessageTrailers(message: string, declared: readonly Identity[]): Problem[];
export function readDeclared(cwd?: string): Identity[];
export function describeProblem(problem: Problem, reveal: boolean): string;
export function parseMailmapAliases(text: string): Identity[];
export function readOurs(cwd?: string): Identity[];
