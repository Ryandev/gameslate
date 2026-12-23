export const RUNNER_FILES: readonly string[];
export function unlandedRunnerFiles(
    git: (args: readonly string[]) => { status: number | null; stdout: string },
): { kind: 'landed' } | { kind: 'unlanded'; files: string[] } | { kind: 'unknown'; why: string };
