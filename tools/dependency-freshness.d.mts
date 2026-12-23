import type { FreshnessResult } from './freshness-issues.mjs';

export const GATE_DAYS: number;
export function findStale(input: {
    workspaces: readonly {
        name: string;
        dependencies: readonly { name: string; current: string }[];
    }[];
    registry: Record<
        string,
        { time: Record<string, string>; versions: readonly string[]; latest: string } | undefined
    >;
    now: number;
    days?: number;
}): FreshnessResult;
export function parseLock(text: string): Map<string, string>;
export function directDependencies(
    manifest: {
        name?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
    },
    lock: Map<string, string>,
): { name: string; current: string }[];
export function flags(argv: readonly string[]): Record<string, string>;
