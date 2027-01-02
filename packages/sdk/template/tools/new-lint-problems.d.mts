export interface Problem {
    file: string;
    line: number;
    endLine: number;
    rule: string;
    severity: number;
    text: string;
}
export type LintResult =
    { kind: 'linted'; problems: Problem[] } | { kind: 'failed'; reason: string };
export type LintRun = (files: readonly string[]) => LintResult;
export function changedRanges(diff: string): Map<string, [number, number][]>;
export function onChangedLine(
    problem: { file: string; line: number; endLine: number },
    changed: Map<string, [number, number][]>,
): boolean;
export function lintRefusal(input: {
    paths: readonly string[];
    lint: LintRun;
    readDiff: (files: readonly string[]) => string;
    isNewFile: (file: string) => boolean;
}): string | undefined;
export function lintFirst<Target extends { paths: readonly string[] }, Verdict>(
    check: (target: Target) => Verdict,
    refusalOf: (target: Target) => string | undefined,
): (target: Target) => Verdict | { passed: false; reason: string };
export function eslintLint(
    spawn: (
        cmd: string,
        args: readonly string[],
        options: object,
    ) => {
        status: number | null;
        stdout?: string | Buffer | null;
        stderr?: string | Buffer | null;
    },
    cwd: string,
): LintRun;
