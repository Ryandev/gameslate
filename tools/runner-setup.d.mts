export type Landed =
    { kind: 'landed' } | { kind: 'unlanded'; files: string[] } | { kind: 'unknown'; why: string };
export const RUNNER_FILES: readonly string[];
export const ALWAYS_LANDED: readonly string[];
export function unlandedRunnerFiles(
    git: (args: readonly string[]) => { status: number | null; stdout: string },
): Landed;
export function landedFor(dir: string, unlanded: Landed): Landed;
