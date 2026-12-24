export const STALE_TITLE: string;
export const OUTAGE_TITLE: string;
export const LIST_LIMIT: number;
export function isOurs(issue: { author?: { login: string } }): boolean;
export function fenced(text: string): string;
export interface Stale {
    workspace: string;
    name: string;
    current: string;
    newer: string;
    ageDays: number;
    kind: 'patch' | 'minor' | 'major';
}
export type FreshnessResult =
    { status: 'checked'; stale: Stale[] } | { status: 'unreachable'; reason: string };
export interface IssueAction {
    op: 'create' | 'edit' | 'close';
    number?: number;
    title: string;
    body: string;
}
export function staleBody(stale: readonly Stale[]): string;
export function outageBody(reason: string): string;
export function planIssues(input: {
    result: FreshnessResult;
    existing: readonly {
        number: number;
        title: string;
        state: string;
        author?: { login: string };
    }[];
}): IssueAction[];
