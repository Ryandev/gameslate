export const RECORD_FILE: string;
export const REPORT_FILE: string;
export interface GatedFile {
    file: string;
    game: string | undefined;
    passed: number;
    skipped: number;
    failed: number;
}
export function isGated(file: string, source: string): boolean;
export function gameOfTest(file: string): string | undefined;
export function wantedVariables(source: string): string[];
export function gatedFiles(
    report: {
        testResults: { name: string; status?: string; assertionResults: { status: string }[] }[];
    },
    root: string,
    readSource: (file: string) => string,
): GatedFile[];
export function skippedLines(files: GatedFile[], readSource: (file: string) => string): string[];
export interface GatedRecord {
    tree: string;
    /** `failed` is missing in a record from before #1433 */
    games: Record<string, { passed: number; skipped: number; failed?: number }>;
}
export function recordOf(files: GatedFile[], tree: string): GatedRecord;
export function mergeRecords(
    was: GatedRecord | undefined,
    now: GatedRecord,
    options: { onlyGated: boolean },
): GatedRecord;
export function gameLines(record: GatedRecord, now?: GatedRecord): string[];
export function runOptions(args: string[]): { onlyGated?: boolean; games?: string[] } | undefined;
export function workingTree(repo: string): string;
export function run(
    repo: string,
    options?: {
        onlyGated?: boolean;
        games?: string[];
        spawn?: (command: string, args: string[], options: object) => { status: number | null };
    },
): number;
export function requireGatedTests(options: {
    repo: string;
    at?: string;
    notes: { sections: { name: string }[]; notRun: { names: string[]; why: string }[] };
    release: { noun: string; games: { id: string; title: string }[] };
}): void;
export function gatedProblems(options: {
    repo: string;
    at: string;
    games: { id: string; title: string }[];
    notRun?: string[];
}): string[];
