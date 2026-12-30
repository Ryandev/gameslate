export { FLOOR_FILE, SCOPES } from './mutation-scopes.mjs';
export type Floors = Record<string, number>;
export interface Survivor {
    file: string;
    line: number;
    mutator: string;
    status: string;
    replacement: string | null;
}
export interface Score {
    /** percent of the mutants that count, one decimal */
    score: number;
    killed: number;
    survived: number;
    noCoverage: number;
    timeout: number;
    /** left out of the score: code that runs once as its file loads */
    ignored: number;
    /** left out of the score: the mutant broke the run or the compile, so no test judged it */
    errored: number;
    survivors: Survivor[];
}
export function wholeReport(scope: string, reports: unknown[]): { files: Record<string, unknown> };
export function scoreOf(report: unknown): Score;
export function parseFloors(text: string): Floors;
export function raise(floors: Floors, scope: string, score: number): Floors;
export function judge(
    floors: Floors,
    scope: string,
    score: number,
): { ok: boolean; floor: number; message: string };
export function summary(scope: string, score: Score, floor: number): string;
