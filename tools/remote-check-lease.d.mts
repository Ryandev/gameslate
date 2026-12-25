export const BEAT_EVERY_MS: number;
export const LEASE_TTL_MS: number;
export interface LeaseLayout {
    pids: string;
    lease(runId: string): string;
    result(runId: string): string;
}
export function beatRun(layout: LeaseLayout, runId: string): { kind: 'beat' | 'finished' };
export function leaseLapsed(
    layout: LeaseLayout,
    runId: string,
    wallNow: number,
    ttlMs?: number,
): boolean;
export function withLease(
    abandoned: () => boolean,
    layout: LeaseLayout,
    runId: string,
    options: { log(line: string): void; now?: () => number },
): () => boolean;
