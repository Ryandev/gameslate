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
export type DiffResult = { kind: 'read'; diff: string } | { kind: 'failed'; reason: string };
export type LintRun = (files: readonly string[]) => LintResult;
export function changedRanges(diff: string): Map<string, [number, number][]>;
export function renamedFiles(diff: string): Map<string, string>;
export function onChangedLine(
    problem: { file: string; line: number; endLine: number },
    changed: Map<string, [number, number][]>,
): boolean;
export function lintRefusal(input: {
    paths: readonly string[];
    lint: LintRun;
    lintHead: (file: string, headPath: string) => LintResult;
    readDiff: (files: readonly string[]) => DiffResult;
    isNewFile: (file: string) => boolean;
    exists: (file: string) => boolean;
}): string | undefined;
export function lintFirst<Target extends { paths: readonly string[] }, Verdict>(
    check: (target: Target) => Verdict,
    refusalOf: (target: Target) => string | undefined,
): (target: Target) => Verdict | { passed: false; reason: string };
type Spawn = (
    cmd: string,
    args: readonly string[],
    options: object,
) => {
    status: number | null;
    stdout?: string | Buffer | null;
    stderr?: string | Buffer | null;
};
export function eslintLintText(
    spawn: Spawn,
    cwd: string,
): (file: string, text: string) => LintResult;
export function eslintLint(spawn: Spawn, cwd: string): LintRun;
