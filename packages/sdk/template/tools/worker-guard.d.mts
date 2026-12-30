export const GUARD_POLL_MS: number;
export function processStart(pid: number, platform?: NodeJS.Platform, run?: unknown): string | null;
export function runGuard(
    guard: { supervisor: number; worker: number; graceMs: number },
    deps?: {
        kill?: (pid: number, signal: NodeJS.Signals | 0) => unknown;
        pollMs?: number;
        exit?: (code: number) => unknown;
        startOf?: (pid: number) => string | null;
        now?: () => number;
        schedule?: (tick: () => unknown, ms: number) => unknown;
    },
): unknown;
export function startGuard(supervisor: number, graceMs?: number): number | undefined;
