import type { IdFiles } from './spec-next-id.mjs';
export interface OpenPr {
    number: number;
    branch: string;
    cross: boolean;
}
export type OpenPrs = { kind: 'answered'; prs: OpenPr[] } | { kind: 'silent'; why: string };
export interface CriterionIdsResult {
    status: number;
    stdout: string;
    stderr: string;
}
export function askGitHub(): string;
export function listOpenPrs(ask: () => string): OpenPrs;
export function prLabel(pr: OpenPr): string;
export function prIds(
    prs: readonly OpenPr[],
    byRef: Map<string, IdFiles>,
): { read: Map<string, IdFiles>; unreadable: OpenPr[] };
export function freeIds(options: {
    area: string;
    count: number;
    mine: IdFiles;
    byRef: Map<string, IdFiles>;
    read: Map<string, IdFiles>;
}): string[];
export function prClashes(options: {
    mine: IdFiles;
    base: IdFiles;
    byRef: Map<string, IdFiles>;
    read: Map<string, IdFiles>;
    own: string;
}): { id: string; refs: string[] }[];
export function run(
    argv: readonly string[],
    deps: { root: string; ask?: () => string },
): CriterionIdsResult;
