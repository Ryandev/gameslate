export function parseArgs(argv: readonly string[]): { message: string; paths: string[] } | string;
export function checkAndCommit(
    commit: { message: string; paths: readonly string[] },
    run: (cmd: string, args: readonly string[]) => number,
): { committed: true } | { committed: false; reason: string };
export function exitStatus(result: { status: number | null; error?: Error }): number;
