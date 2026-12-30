export interface ProcessRow {
    pid: number;
    ppid: number;
}
export function descendantsOf(root: number, table: readonly ProcessRow[]): number[];
export function processTable(run?: unknown): ProcessRow[] | null;
export function makeStopper(options: {
    child: { pid?: number; kill(signal: NodeJS.Signals): unknown };
    byGroup: boolean;
    kill: (pid: number, signal: NodeJS.Signals | 0) => unknown;
    platform: NodeJS.Platform;
    name: string;
    listProcesses: () => ProcessRow[] | null;
    forwardSecondStop: boolean;
    secondKillMs: number;
    interactive: boolean;
    graceMs: number;
}): {
    state: { stopped: NodeJS.Signals | null; escalated: boolean };
    stop(signal: NodeJS.Signals): void;
    cancelTimer(): void;
};
