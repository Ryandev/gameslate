export interface CancelLayout {
    pids: string;
    pid(runId: string): string;
    cancelled(runId: string): string;
    lease(runId: string): string;
    result(runId: string): string;
}
export interface RunRecord {
    runId: string;
    pid: number;
    procStart: string | null;
}
export function recordRun(layout: CancelLayout, record: RunRecord): void;
export function forgetRun(layout: CancelLayout, runId: string): void;
export function startMarked(layout: CancelLayout, runId: string): boolean;
export function cancelRun(
    layout: CancelLayout,
    runId: string,
    deps?: { readStart?(pid: number): string | null; kill?(pid: number, signal: string): void },
): { kind: 'signalled' | 'finished' | 'gone' | 'marked' };
