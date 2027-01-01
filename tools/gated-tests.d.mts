export const RECORD_FILE: string;
export const REPORT_FILE: string;
export const GATED: RegExp;
export interface GatedFile {
    file: string;
    game: string | undefined;
    passed: number;
    skipped: number;
    failed: number;
}
export function gameOfTest(file: string): string | undefined;
export function wantedVariables(source: string): string[];
export function gatedFiles(
    report: { testResults: { name: string; assertionResults: { status: string }[] }[] },
    root: string,
): GatedFile[];
export function skippedLines(files: GatedFile[], readSource: (file: string) => string): string[];
export function recordOf(
    files: GatedFile[],
    tree: string,
): { tree: string; games: Record<string, { passed: number; skipped: number }> };
export function workingTree(repo: string): string;
export function requireGatedTests(options: {
    repo: string;
    at?: string;
    notes: { sections: { name: string }[] };
    release: { noun: string; games: { id: string; title: string }[] };
}): void;
export function gatedProblems(options: {
    repo: string;
    at: string;
    games: { id: string; title: string }[];
}): string[];
