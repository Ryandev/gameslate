/** The account whose reviews count. */
export const REVIEWER: string;
type Git = (...args: string[]) => string;
export interface GateComment {
    id: number;
    login: string;
    body: string;
    createdAt: string;
}
export interface GateCommit {
    sha: string;
    parents: string[];
    secondParentOnMain: boolean;
}
export const REVIEW_LINE: RegExp;
export function parseReview(
    body: string,
): { sha: string; verdict: 'ready' | 'changes-needed' } | undefined;
export function latestReview(
    comments: readonly GateComment[],
    reviewer: string,
): { sha: string; verdict: 'ready' | 'changes-needed' } | undefined;
export function judge(input: {
    comments: readonly GateComment[];
    reviewer: string;
    head: string;
    since: (sha: string) => GateCommit[] | null;
}): { pass: boolean; reason: string };
export function gitSince(
    git: Git,
    mainRef: string,
    head: string,
): (sha: string) => GateCommit[] | null;
export function outputLines(verdict: { state: string; description: string; head: string }): string;
