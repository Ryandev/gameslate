import type { Decision } from './audit-deps.mjs';

export const TITLE_PREFIX: string;
export const COULDNT_RUN_TITLE: string;
export const MAX_ACTIONS: number;
export const SKILL: string;
export function isBot(author: unknown): boolean;

export type AuditReport = Decision & { severity: string; devSeverity: string };
export type AuditRun =
    | { exit: 0 | 1; report: AuditReport; error?: string }
    | { exit: 2; report?: undefined; error: string };
export interface OpenIssue {
    number: number;
    title: string;
    body: string;
    author?: { login?: string; is_bot?: boolean };
}
export type AuditAction =
    | { kind: 'open'; title: string; body: string }
    | { kind: 'update'; number: number; title: string; body: string }
    | { kind: 'close'; number: number; title: string; comment: string };

export function planActions(input: {
    run: AuditRun;
    openIssues: readonly OpenIssue[];
    hasSkill?: boolean;
}): AuditAction[];
export function writePlan(
    actions: readonly AuditAction[],
    io: { dir: string; write: (file: string, text: string) => void },
): void;
